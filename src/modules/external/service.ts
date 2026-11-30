import { Prisma, type ExternalItem } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { REFRESH_CONCURRENCY } from '../../config/constants.js';
import { mapWithConcurrency } from '../../lib/concurrency.js';
import { adaptersForKind, allAdapters } from './registry.js';
import { isEventSection, sectionLimitFor, tabByKind, type SourceKind } from './sections.js';
import {
  enrichItemsWithPreviews,
  getLinkPreview,
  isLinkPreviewConfigured,
} from './link-preview.js';
import type { RawExternalItem, SourceAdapter } from './types.js';

const RETRY_DELAY_MS = 30 * 60 * 1000;
/** Feeds can be very large; only the newest slice is worth storing for a 30-60 item cache. */
const MAX_ITEMS_PER_SOURCE = 120;

/** Seeds the ExternalSource table so health information exists before the first refresh. */
export const ensureSources = async (): Promise<void> => {
  for (const adapter of allAdapters) {
    await prisma.externalSource.upsert({
      where: { key: adapter.key },
      create: {
        key: adapter.key,
        name: adapter.name,
        kind: adapter.kind,
        section: adapter.section,
        url: adapter.url,
      },
      update: {
        name: adapter.name,
        kind: adapter.kind,
        section: adapter.section,
        url: adapter.url,
      },
    });
  }
};

const isUsable = (item: { title: string; url: string }): boolean =>
  item.title.trim().length > 0 && item.url.startsWith('http');

/**
 * Adapter metadata is free-form, but it is written straight into a JSON column and read by the
 * UI. Keep it to short primitives so a malformed adapter cannot store structures the reader
 * has to guess at.
 */
const sanitizeMetadata = (
  value: unknown,
): Record<string, string | number | boolean> | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const clean: Record<string, string | number | boolean> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'string') {
      if (raw.length > 0) clean[key] = raw.slice(0, 500);
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      clean[key] = raw;
    } else if (typeof raw === 'boolean') {
      clean[key] = raw;
    }
  }

  return Object.keys(clean).length > 0 ? clean : undefined;
};

/**
 * Removes cached rows that no longer have an adapter. Without this, deleting a source from the
 * registry leaves its items in the cache forever: nothing refreshes them and nothing prunes them.
 * Runs at worker start, where the registry is known to be complete.
 */
export const pruneOrphanSources = async (): Promise<void> => {
  const keys = allAdapters.map((adapter) => adapter.key);
  const items = await prisma.externalItem.deleteMany({ where: { sourceKey: { notIn: keys } } });
  const sources = await prisma.externalSource.deleteMany({ where: { key: { notIn: keys } } });
  if (items.count > 0 || sources.count > 0) {
    logger.info({ items: items.count, sources: sources.count }, 'removed orphaned sources');
  }
};

export interface SourceRefreshResult {
  key: string;
  status: 'ok' | 'failed' | 'skipped';
  itemCount: number;
  error?: string;
}

export const refreshSource = async (
  adapter: SourceAdapter,
  options: { force?: boolean } = {},
): Promise<SourceRefreshResult> => {
  const source = await prisma.externalSource.upsert({
    where: { key: adapter.key },
    create: {
      key: adapter.key,
      name: adapter.name,
      kind: adapter.kind,
      section: adapter.section,
      url: adapter.url,
    },
    update: {},
  });

  if (!options.force && source.nextRetryAt && source.nextRetryAt.getTime() > Date.now()) {
    return { key: adapter.key, status: 'skipped', itemCount: 0 };
  }

  const startedAt = Date.now();
  await prisma.externalSource.update({
    where: { key: adapter.key },
    data: { lastAttemptAt: new Date() },
  });

  try {
    let items: RawExternalItem[] = (await adapter.fetchItems())
      .filter(isUsable)
      .slice(0, MAX_ITEMS_PER_SOURCE);

    /**
     * A feed that parses successfully but yields nothing is almost always a publisher
     * problem, not an empty section. Treat it as a failure so the previous snapshot survives
     * instead of being deleted by the replace step below.
     */
    if (items.length === 0) {
      const existing = await prisma.externalItem.count({ where: { sourceKey: adapter.key } });
      if (existing > 0) {
        throw new Error('Source returned no usable items; keeping the previous snapshot');
      }
    }

    // Article sections only: feeds stay the primary source of metadata, previews fill gaps.
    const presentation = tabByKind(adapter.kind).sections.find(
      (section) => section.key === adapter.section,
    )?.presentation;
    if (presentation === 'article' && isLinkPreviewConfigured()) {
      items = await enrichItemsWithPreviews(items, getLinkPreview);
    }

    /**
     * The cache is replaced, not merged. Anything the adapter no longer returns — a video that
     * is now too short, a closed event, a delisted repository — is deleted in the same
     * transaction that writes the new snapshot, so stale rows cannot survive a refresh.
     */
    const keep = items.map((item) => item.externalId);

    await prisma.$transaction([
      prisma.externalItem.deleteMany({
        where: { sourceKey: adapter.key, externalId: { notIn: keep } },
      }),
      ...items.map((item) =>
        prisma.externalItem.upsert({
          where: { sourceKey_externalId: { sourceKey: adapter.key, externalId: item.externalId } },
          create: {
            sourceKey: adapter.key,
            kind: adapter.kind,
            section: adapter.section,
            externalId: item.externalId,
            title: item.title,
            url: item.url,
            summary: item.summary ?? null,
            imageUrl: item.imageUrl ?? null,
            author: item.author ?? null,
            publishedAt: item.publishedAt ?? null,
            startsAt: item.startsAt ?? null,
            endsAt: item.endsAt ?? null,
            metadata: sanitizeMetadata(item.metadata),
            fetchedAt: new Date(),
          },
          update: {
            kind: adapter.kind,
            section: adapter.section,
            title: item.title,
            url: item.url,
            summary: item.summary ?? null,
            imageUrl: item.imageUrl ?? null,
            author: item.author ?? null,
            publishedAt: item.publishedAt ?? null,
            startsAt: item.startsAt ?? null,
            endsAt: item.endsAt ?? null,
            metadata: sanitizeMetadata(item.metadata),
            fetchedAt: new Date(),
          },
        }),
      ),
    ]);

    await prisma.externalSource.update({
      where: { key: adapter.key },
      data: {
        lastSuccessAt: new Date(),
        responseTimeMs: Date.now() - startedAt,
        consecutiveFailures: 0,
        lastError: null,
        nextRetryAt: null,
      },
    });

    await pruneSection(adapter.kind, adapter.section);

    return { key: adapter.key, status: 'ok', itemCount: items.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    await prisma.externalSource.update({
      where: { key: adapter.key },
      data: {
        consecutiveFailures: { increment: 1 },
        lastError: message.slice(0, 500),
        responseTimeMs: Date.now() - startedAt,
        nextRetryAt: new Date(Date.now() + RETRY_DELAY_MS),
      },
    });
    logger.warn({ source: adapter.key, err: error }, 'external source refresh failed');
    return { key: adapter.key, status: 'failed', itemCount: 0, error: message };
  }
};

const pruneSection = async (kind: SourceKind, section: string): Promise<void> => {
  const limit = sectionLimitFor(kind);

  if (isEventSection(kind, section)) {
    await prisma.externalItem.deleteMany({
      where: { kind, section, endsAt: { lt: new Date() } },
    });
    const upcoming = await prisma.externalItem.findMany({
      where: { kind, section },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true },
    });
    if (upcoming.length === 0) return;
    await prisma.externalItem.deleteMany({
      where: { kind, section, id: { notIn: upcoming.map((item) => item.id) } },
    });
    return;
  }

  const keep = await prisma.externalItem.findMany({
    where: { kind, section },
    orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { fetchedAt: 'desc' }],
    take: limit,
    select: { id: true },
  });
  if (keep.length === 0) return;

  await prisma.externalItem.deleteMany({
    where: { kind, section, id: { notIn: keep.map((item) => item.id) } },
  });
};

export const refreshKind = async (kind: SourceKind): Promise<SourceRefreshResult[]> => {
  const adapters = adaptersForKind(kind);

  // Bounded concurrency: fast feeds finish immediately, and a slow one occupies one slot
  // rather than blocking every source behind it.
  const results = await mapWithConcurrency(adapters, REFRESH_CONCURRENCY, (adapter) =>
    refreshSource(adapter),
  );

  const sections = [...new Set(adapters.map((adapter) => adapter.section))];
  for (const section of sections) {
    await pruneSection(kind, section);
  }

  return results;
};

export const itemToDto = (item: ExternalItem) => ({
  id: item.id,
  source: item.sourceKey,
  section: item.section,
  title: item.title,
  url: item.url,
  summary: item.summary,
  imageUrl: item.imageUrl,
  author: item.author,
  publishedAt: item.publishedAt?.toISOString() ?? null,
  startsAt: item.startsAt?.toISOString() ?? null,
  endsAt: item.endsAt?.toISOString() ?? null,
  metadata: item.metadata,
});

export const loadSectionItems = async (
  kind: SourceKind,
  section: string,
): Promise<ExternalItem[]> => {
  if (isEventSection(kind, section)) {
    // Events are ordered by their start time. Hackathons publish only a registration deadline,
    // which the adapter stores in `startsAt`, so they end up ordered by that deadline too.
    return prisma.externalItem.findMany({
      where: {
        kind,
        section,
        OR: [{ endsAt: { gt: new Date() } }, { endsAt: null }],
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
  }

  return prisma.externalItem.findMany({
    where: { kind, section },
    orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { fetchedAt: 'desc' }],
  });
};

const orderEvents = (items: ExternalItem[]): ExternalItem[] => {
  const now = Date.now();
  const ongoing: ExternalItem[] = [];
  const upcoming: ExternalItem[] = [];

  for (const item of items) {
    const starts = item.startsAt?.getTime() ?? null;
    const ends = item.endsAt?.getTime() ?? null;
    if (ends !== null && ends <= now) continue;
    if (starts !== null && starts <= now) ongoing.push(item);
    else upcoming.push(item);
  }

  ongoing.sort((a, b) => (a.startsAt?.getTime() ?? 0) - (b.startsAt?.getTime() ?? 0));
  upcoming.sort((a, b) => (a.startsAt?.getTime() ?? 0) - (b.startsAt?.getTime() ?? 0));
  return [...ongoing, ...upcoming];
};

export interface SectionPage {
  items: ReturnType<typeof itemToDto>[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
}

/**
 * Position of an item inside a section's order. `key` is the item's date as an ISO string,
 * or null for items without one (which sort last). The id breaks ties.
 */
interface SectionCursor {
  id: string;
  key: string | null;
}

const sortKeyOf = (item: ExternalItem, event: boolean): string | null =>
  event ? (item.startsAt?.toISOString() ?? null) : (item.publishedAt?.toISOString() ?? null);

const encodeCursor = (item: ExternalItem, event: boolean): string =>
  Buffer.from(JSON.stringify({ i: item.id, k: sortKeyOf(item, event) }), 'utf8').toString(
    'base64url',
  );

const decodeCursor = (raw: string | undefined): SectionCursor | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      i?: unknown;
      k?: unknown;
    };
    if (typeof parsed.i !== 'string') return null;
    return { id: parsed.i, key: typeof parsed.k === 'string' ? parsed.k : null };
  } catch {
    return null;
  }
};

/** True when `item` comes after `cursor` in the section's order. */
const isAfterCursor = (item: ExternalItem, cursor: SectionCursor, event: boolean): boolean => {
  const key = sortKeyOf(item, event);

  // Items without a date always sit at the end.
  if (cursor.key === null) return key === null && item.id > cursor.id;
  if (key === null) return true;

  if (event) {
    return key > cursor.key || (key === cursor.key && item.id > cursor.id);
  }
  return key < cursor.key || (key === cursor.key && item.id > cursor.id);
};

/**
 * Turns free text into a tsquery that matches every word as a prefix, so results appear while
 * the reader is still typing. Only letters and digits survive, which means a stray `%` or `'`
 * is searched for literally instead of becoming SQL syntax.
 */
const toPrefixQuery = (term: string): string | null => {
  const tokens = term
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.slice(0, 8);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((token) => `${token}:*`).join(' & ');
};

/**
 * Full-text search over titles, ranked by relevance. The index on
 * `to_tsvector('english', "title")` is only used when the query repeats that expression exactly,
 * so it is spelled out here rather than hidden behind a helper.
 */
const searchSectionItems = async (options: {
  kind: SourceKind;
  sections: readonly string[];
  term: string;
}): Promise<ExternalItem[]> => {
  if (options.sections.length === 0) return [];

  const tsquery = toPrefixQuery(options.term);
  if (!tsquery) return [];

  const ranked = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id"
    FROM "ExternalItem"
    WHERE "kind" = ${options.kind}
      AND "section" IN (${Prisma.join(options.sections)})
      AND to_tsvector('english', "title") @@ to_tsquery('english', ${tsquery})
    ORDER BY ts_rank(to_tsvector('english', "title"), to_tsquery('english', ${tsquery})) DESC,
             "publishedAt" DESC NULLS LAST,
             "id" ASC
  `);

  if (ranked.length === 0) return [];

  const ids = ranked.map((row) => row.id);
  const items = await prisma.externalItem.findMany({ where: { id: { in: ids } } });
  const byId = new Map(items.map((item) => [item.id, item]));
  return ids.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
};

export interface SectionSummary {
  section: string;
  total: number;
  hasMore: boolean;
  items: ReturnType<typeof itemToDto>[];
}

/**
 * Every section of one tab in a single query. The cache is small (30–60 rows per section), so
 * one read and a grouping pass is cheaper than one query per section. A `query` filters titles
 * across the whole tab, which is how the search bar works.
 */
export const loadSectionSummaries = async (options: {
  kind: SourceKind;
  sections: readonly string[];
  limit: number;
  query?: string;
}): Promise<SectionSummary[]> => {
  if (options.sections.length === 0) return [];

  const search = options.query?.trim();

  const rows = search
    ? await searchSectionItems({
        kind: options.kind,
        sections: options.sections,
        term: search,
      })
    : await prisma.externalItem.findMany({
        where: {
          kind: options.kind,
          section: { in: [...options.sections] },
        },
        orderBy: [
          { publishedAt: { sort: 'desc', nulls: 'last' } },
          { startsAt: 'asc' },
          { id: 'asc' },
        ],
      });

  const grouped = new Map<string, ExternalItem[]>();
  for (const row of rows) {
    const list = grouped.get(row.section);
    if (list) list.push(row);
    else grouped.set(row.section, [row]);
  }

  const summaries: SectionSummary[] = [];
  for (const section of options.sections) {
    const items = grouped.get(section) ?? [];
    const event = isEventSection(options.kind, section);
    const ordered = event ? orderEvents(items) : items;
    if (ordered.length === 0) continue;

    summaries.push({
      section,
      total: ordered.length,
      hasMore: ordered.length > options.limit,
      items: ordered.slice(0, options.limit).map(itemToDto),
    });
  }

  return summaries;
};

export const paginateSection = async (options: {
  kind: SourceKind;
  section: string;
  limit: number;
  cursor?: string;
}): Promise<SectionPage> => {
  const event = isEventSection(options.kind, options.section);
  const loaded = await loadSectionItems(options.kind, options.section);
  const ordered = event ? orderEvents(loaded) : loaded;

  const cursor = decodeCursor(options.cursor);
  let start = 0;

  if (cursor) {
    const index = ordered.findIndex((item) => item.id === cursor.id);
    if (index >= 0) {
      start = index + 1;
    } else {
      // The item the reader last saw is gone (the snapshot refreshed). Resume at the first
      // item that sorts after it, so nothing is repeated and nothing is skipped.
      const resumed = ordered.findIndex((item) => isAfterCursor(item, cursor, event));
      start = resumed >= 0 ? resumed : ordered.length;
    }
  }

  const slice = ordered.slice(start, start + options.limit);
  const hasMore = start + options.limit < ordered.length;
  const last = slice[slice.length - 1];

  return {
    items: slice.map(itemToDto),
    total: ordered.length,
    hasMore,
    nextCursor: hasMore && last ? encodeCursor(last, event) : null,
  };
};
