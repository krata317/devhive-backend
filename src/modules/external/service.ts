import type { ExternalItem, SourceKind } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import {
  EVENT_ITEMS_PER_SECTION,
  NEWS_ITEMS_PER_SECTION,
  PODCAST_ITEMS_PER_SECTION,
  REFRESH_CONCURRENCY,
  TRENDING_ITEMS_PER_SECTION,
} from '../../config/constants.js';
import { mapWithConcurrency } from '../../lib/concurrency.js';
import { adaptersForKind, allAdapters } from './registry.js';
import {
  enrichItemsWithPreviews,
  getLinkPreview,
  isLinkPreviewConfigured,
} from './link-preview.js';
import type { RawExternalItem, SourceAdapter } from './types.js';

const RETRY_DELAY_MS = 30 * 60 * 1000;
/** Feeds can be very large; only the newest slice is worth storing for a 25-40 item cache. */
const MAX_ITEMS_PER_SOURCE = 60;

export const sectionLimitFor = (kind: SourceKind): number => {
  if (kind === 'NEWS') return NEWS_ITEMS_PER_SECTION;
  if (kind === 'EVENT') return EVENT_ITEMS_PER_SECTION;
  if (kind === 'PODCAST') return PODCAST_ITEMS_PER_SECTION;
  return TRENDING_ITEMS_PER_SECTION;
};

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

    // News only: feeds stay the primary source of metadata, previews fill in what is missing.
    if (adapter.kind === 'NEWS' && isLinkPreviewConfigured()) {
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

  if (kind === 'EVENT') {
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
  if (kind === 'EVENT') {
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

const sortKeyOf = (item: ExternalItem, kind: SourceKind): string | null =>
  kind === 'EVENT'
    ? (item.startsAt?.toISOString() ?? null)
    : (item.publishedAt?.toISOString() ?? null);

const encodeCursor = (item: ExternalItem, kind: SourceKind): string =>
  Buffer.from(JSON.stringify({ i: item.id, k: sortKeyOf(item, kind) }), 'utf8').toString(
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
const isAfterCursor = (item: ExternalItem, cursor: SectionCursor, kind: SourceKind): boolean => {
  const key = sortKeyOf(item, kind);

  // Items without a date always sit at the end.
  if (cursor.key === null) return key === null && item.id > cursor.id;
  if (key === null) return true;

  if (kind === 'EVENT') {
    return key > cursor.key || (key === cursor.key && item.id > cursor.id);
  }
  return key < cursor.key || (key === cursor.key && item.id > cursor.id);
};

/**
 * Sections are ordered once, by the worker, and served in that same order until the next
 * refresh. Nothing is shuffled per request, so a reader sees a stable list across reloads.
 */
export interface SectionSummary {
  section: string;
  total: number;
  hasMore: boolean;
  items: ReturnType<typeof itemToDto>[];
}

/**
 * Every section of one kind in a single query. The cache is small (25–50 rows per section), so
 * one read and a grouping pass is cheaper than one query per section.
 */
export const loadSectionSummaries = async (options: {
  kind: SourceKind;
  sections: readonly string[];
  limit: number;
}): Promise<SectionSummary[]> => {
  if (options.sections.length === 0) return [];

  const rows = await prisma.externalItem.findMany({
    where: {
      kind: options.kind,
      section: { in: [...options.sections] },
      ...(options.kind === 'EVENT'
        ? { OR: [{ endsAt: { gt: new Date() } }, { endsAt: null }] }
        : {}),
    },
    orderBy:
      options.kind === 'EVENT'
        ? [{ startsAt: 'asc' }, { id: 'asc' }]
        : [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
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
    const ordered = options.kind === 'EVENT' ? orderEvents(items) : items;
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
  const loaded = await loadSectionItems(options.kind, options.section);
  const ordered = options.kind === 'EVENT' ? orderEvents(loaded) : loaded;

  const cursor = decodeCursor(options.cursor);
  let start = 0;

  if (cursor) {
    const index = ordered.findIndex((item) => item.id === cursor.id);
    if (index >= 0) {
      start = index + 1;
    } else {
      // The item the reader last saw is gone (the snapshot refreshed). Resume at the first
      // item that sorts after it, so nothing is repeated and nothing is skipped.
      const resumed = ordered.findIndex((item) => isAfterCursor(item, cursor, options.kind));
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
    nextCursor: hasMore && last ? encodeCursor(last, options.kind) : null,
  };
};
