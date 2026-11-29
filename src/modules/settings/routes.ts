import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { sendData } from '../../lib/http.js';
import { requireUser } from '../../plugins/auth.js';
import { parseNotificationPrefs, DEFAULT_NOTIFICATION_PREFS } from '../notifications/service.js';
import { parseProfileVisibility } from '../users/serialize.js';
import { normalizeSectionOrder, tabBySlug } from '../external/sections.js';
import { AppError } from '../../lib/errors.js';

const displayModeSchema = z.enum(['light', 'dark', 'system']);
const accentColorSchema = z.enum([
  'ember',
  'violet',
  'blue',
  'green',
  'amber',
  'rose',
  'teal',
  'slate',
]);

const notificationPrefsSchema = z.object({
  social: z.object({ onPlatform: z.boolean(), email: z.boolean() }).partial().optional(),
  account: z.object({ onPlatform: z.boolean(), email: z.boolean() }).partial().optional(),
  community: z.object({ onPlatform: z.boolean(), email: z.boolean() }).partial().optional(),
  content: z.object({ onPlatform: z.boolean(), email: z.boolean() }).partial().optional(),
});

const sectionOrderSchema = z.record(z.string().max(40), z.array(z.string().max(60)).max(20));

const settingsSelect = {
  displayMode: true,
  accentColor: true,
  sectionOrder: true,
  profileVisibility: true,
  notificationPrefs: true,
} as const;

/**
 * A saved order must be a complete permutation of a real tab. Rejecting anything else keeps
 * the stored value meaningful instead of silently repairing a broken client.
 */
const assertValidOrders = (value: Record<string, string[]> | undefined): void => {
  if (!value) return;

  for (const [slug, order] of Object.entries(value)) {
    const tab = tabBySlug(slug);
    if (!tab) throw new AppError('BAD_REQUEST', `Unknown tab in section order: ${slug}`);

    const expected = tab.sections.map((section) => section.key);
    const complete =
      order.length === expected.length &&
      new Set(order).size === order.length &&
      expected.every((key) => order.includes(key));

    if (!complete) {
      throw new AppError('BAD_REQUEST', `Section order for ${slug} must list every section once`);
    }
  }
};

const readSettings = (userId: string) =>
  prisma.userSettings.findUnique({ where: { userId }, select: settingsSelect });

const serialize = (settings: Awaited<ReturnType<typeof readSettings>>) => ({
  displayMode: settings?.displayMode ?? 'system',
  accentColor: settings?.accentColor ?? 'ember',
  sectionOrder: normalizeSectionOrder(settings?.sectionOrder),
  profileVisibility: parseProfileVisibility(settings?.profileVisibility),
  notificationPrefs: parseNotificationPrefs(
    settings?.notificationPrefs ?? DEFAULT_NOTIFICATION_PREFS,
  ),
});

export const settingsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/settings',
    {
      preHandler: app.authenticate,
      schema: { tags: ['Settings'], summary: 'Read your settings' },
    },
    async (request, reply) => {
      const auth = requireUser(request);
      return sendData(reply, serialize(await readSettings(auth.user.id)));
    },
  );

  app.patch(
    '/settings',
    {
      preHandler: app.authenticate,
      schema: {
        tags: ['Settings'],
        summary: 'Update settings',
        body: z.object({
          displayMode: displayModeSchema.optional(),
          accentColor: accentColorSchema.optional(),
          sectionOrder: sectionOrderSchema.optional(),
          profileVisibility: z
            .object({
              about: z.boolean().optional(),
              socialLinks: z.boolean().optional(),
              followers: z.boolean().optional(),
              following: z.boolean().optional(),
            })
            .optional(),
          notificationPrefs: notificationPrefsSchema.optional(),
        }),
      },
    },
    async (request, reply) => {
      const auth = requireUser(request);
      assertValidOrders(request.body.sectionOrder);
      const current = await readSettings(auth.user.id);

      const mergedVisibility = {
        ...parseProfileVisibility(current?.profileVisibility),
        ...(request.body.profileVisibility ?? {}),
      };

      const currentPrefs = parseNotificationPrefs(
        current?.notificationPrefs ?? DEFAULT_NOTIFICATION_PREFS,
      );
      const mergedPrefs = request.body.notificationPrefs
        ? {
            social: { ...currentPrefs.social, ...request.body.notificationPrefs.social },
            account: { ...currentPrefs.account, ...request.body.notificationPrefs.account },
            community: { ...currentPrefs.community, ...request.body.notificationPrefs.community },
            content: { ...currentPrefs.content, ...request.body.notificationPrefs.content },
          }
        : currentPrefs;

      const mergedOrder = request.body.sectionOrder
        ? normalizeSectionOrder({
            ...normalizeSectionOrder(current?.sectionOrder),
            ...request.body.sectionOrder,
          })
        : normalizeSectionOrder(current?.sectionOrder);

      const updated = await prisma.userSettings.upsert({
        where: { userId: auth.user.id },
        create: {
          userId: auth.user.id,
          displayMode: request.body.displayMode ?? 'system',
          accentColor: request.body.accentColor ?? 'ember',
          sectionOrder: mergedOrder as unknown as Prisma.InputJsonValue,
          profileVisibility: mergedVisibility,
          notificationPrefs: mergedPrefs as unknown as Prisma.InputJsonValue,
        },
        update: {
          ...(request.body.displayMode ? { displayMode: request.body.displayMode } : {}),
          ...(request.body.accentColor ? { accentColor: request.body.accentColor } : {}),
          sectionOrder: mergedOrder as unknown as Prisma.InputJsonValue,
          profileVisibility: mergedVisibility,
          notificationPrefs: mergedPrefs as unknown as Prisma.InputJsonValue,
        },
        select: settingsSelect,
      });

      return sendData(reply, serialize(updated));
    },
  );
};
