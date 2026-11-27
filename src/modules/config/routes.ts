import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sendData } from '../../lib/http.js';
import { env } from '../../config/env.js';

/**
 * Runtime configuration for clients.
 *
 * The web client reads `siteUrl` from here instead of baking a domain into its bundle. That
 * keeps one source of truth: changing `SITE_URL` in the backend environment changes the
 * address used by emails, post URLs, share links and previews at the same time, with no
 * frontend rebuild.
 */
export const configRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/config',
    {
      schema: {
        tags: ['Meta'],
        summary: 'Public runtime configuration',
        response: {
          200: z.object({
            data: z.object({
              siteUrl: z.string().url(),
            }),
          }),
        },
      },
    },
    async (_request, reply) => sendData(reply, { siteUrl: env.SITE_URL.replace(/\/+$/, '') }),
  );
};
