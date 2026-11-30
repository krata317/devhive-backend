import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sendData, sendPage } from '../../lib/http.js';
import { prisma } from '../../lib/prisma.js';
import { loadSectionSummaries, paginateSection } from './service.js';
import { tabBySlug, type TabDefinition } from './sections.js';
import type { AppInstance } from '../../types.js';

const querySchema = z.object({
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(60).optional(),
});

const tabQuerySchema = z.object({
  /** Title search across every section in the tab. */
  q: z.string().trim().max(120).optional(),
  preview: z.coerce.number().int().min(1).max(60).optional(),
  /** Comma-separated section keys. A rail that shows three headlines should not download a tab. */
  sections: z.string().trim().max(200).optional(),
});

/**
 * The reader's section order for a tab, falling back to the declared order. Unknown keys are
 * dropped and missing ones are appended, so a stale preference can never hide a section.
 */
const sectionOrder = async (userId: string | undefined, tab: TabDefinition): Promise<string[]> => {
  const fallback = tab.sections.map((section) => section.key);
  if (!userId) return fallback;

  const settings = await prisma.userSettings.findUnique({
    where: { userId },
    select: { sectionOrder: true },
  });

  const stored = settings?.sectionOrder;
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return fallback;

  const requested = (stored as Record<string, unknown>)[tab.slug];
  if (!Array.isArray(requested)) return fallback;

  const allowed = new Set(fallback);
  const filtered = [
    ...new Set(
      requested.filter(
        (section): section is string => typeof section === 'string' && allowed.has(section),
      ),
    ),
  ];
  for (const section of fallback) {
    if (!filtered.includes(section)) filtered.push(section);
  }
  return filtered;
};

const notFound = (message: string) => ({
  error: { code: 'NOT_FOUND', message },
});

const registerTabRoutes = (app: AppInstance): void => {
  app.get(
    '/content/:tab',
    {
      preHandler: app.optionalAuthenticate,
      schema: {
        tags: ['Content'],
        summary: 'Sections and preview items for one tab',
        params: z.object({ tab: z.string().max(40) }),
        querystring: tabQuerySchema,
      },
    },
    async (request, reply) => {
      const tab = tabBySlug(request.params.tab);
      if (!tab) return reply.code(404).send(notFound('Unknown tab'));

      const query = request.query.q?.trim();
      const order = await sectionOrder(request.auth?.user.id, tab);
      // A search widens the preview so a match near the end of a section is still found.
      const preview = request.query.preview ?? (query ? 50 : tab.preview);

      const requested = request.query.sections
        ?.split(',')
        .map((section) => section.trim())
        .filter(Boolean);
      const sections =
        requested && requested.length > 0
          ? order.filter((section) => requested.includes(section))
          : order;

      const summaries = await loadSectionSummaries({
        kind: tab.kind,
        sections,
        limit: preview,
        query,
      });

      const definitions = new Map(tab.sections.map((section) => [section.key, section]));

      return sendData(reply, {
        tab: { slug: tab.slug, label: tab.label, description: tab.description },
        sections: summaries.flatMap((summary) => {
          const definition = definitions.get(summary.section);
          if (!definition) return [];
          return [
            {
              key: definition.key,
              label: definition.label,
              description: definition.description,
              presentation: definition.presentation,
              total: summary.total,
              hasMore: summary.hasMore,
              items: summary.items,
            },
          ];
        }),
      });
    },
  );

  app.get(
    '/content/:tab/:section',
    {
      preHandler: app.optionalAuthenticate,
      schema: {
        tags: ['Content'],
        summary: 'Paginated items for one section of a tab',
        params: z.object({ tab: z.string().max(40), section: z.string().max(60) }),
        querystring: querySchema,
      },
    },
    async (request, reply) => {
      const tab = tabBySlug(request.params.tab);
      if (!tab) return reply.code(404).send(notFound('Unknown tab'));

      const definition = tab.sections.find((section) => section.key === request.params.section);
      if (!definition) return reply.code(404).send(notFound('Unknown section'));

      const limit = request.query.limit ?? 12;
      const page = await paginateSection({
        kind: tab.kind,
        section: definition.key,
        limit,
        cursor: request.query.cursor,
      });

      return sendPage(reply, page.items, {
        total: page.total,
        hasMore: page.hasMore,
        limit,
        nextCursor: page.nextCursor,
      });
    },
  );
};

export const externalRoutes: FastifyPluginAsyncZod = async (app) => {
  registerTabRoutes(app);
};
