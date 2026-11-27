import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const siteUrl = (): string => env.SITE_URL.replace(/\/+$/, '');

let cachedShell: { html: string | null; readAt: number } | null = null;
const SHELL_TTL_MS = 60_000;

/**
 * The built single-page app, used as the document shell. Cached briefly: a rebuild replaces the
 * hashed asset names, and serving the old shell for a minute is acceptable while serving it
 * forever would break every preview until the API restarts.
 */
const readShell = async (): Promise<string | null> => {
  if (cachedShell && Date.now() - cachedShell.readAt < SHELL_TTL_MS) return cachedShell.html;

  try {
    const html = await readFile(resolve(join(env.WEB_DIST_DIR, 'index.html')), 'utf8');
    cachedShell = { html, readAt: Date.now() };
    return html;
  } catch {
    cachedShell = { html: null, readAt: Date.now() };
    return null;
  }
};

interface PreviewMeta {
  title: string;
  description: string;
  url: string;
  indexable: boolean;
}

const metaTags = ({ title, description, url, indexable }: PreviewMeta): string => {
  const image = `${siteUrl()}/brand/icon-512.png`;
  return [
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta property="og:site_name" content="DevHive" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    indexable ? '' : '<meta name="robots" content="noindex" />',
  ]
    .filter(Boolean)
    .join('\n    ');
};

const document = (shell: string | null, meta: PreviewMeta): string => {
  const head = metaTags(meta);
  const titleTag = `<title>${escapeHtml(meta.title)}</title>`;

  if (!shell) {
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${titleTag}
    ${head}
  </head>
  <body>
    <p><a href="${escapeHtml(meta.url)}">Open this post on DevHive</a></p>
  </body>
</html>`;
  }

  // Drop the generic description so crawlers only see the post's own.
  const cleaned = shell.replace(/<meta\s+name="description"[^>]*>\s*/i, '');
  const withTitle = /<title>[\s\S]*?<\/title>/i.test(cleaned)
    ? cleaned.replace(/<title>[\s\S]*?<\/title>/i, titleTag)
    : cleaned.replace(/<\/head>/i, `  ${titleTag}\n  </head>`);

  return withTitle.replace(/<\/head>/i, `  ${head}\n  </head>`);
};

/**
 * Crawlers do not run JavaScript, so a single-page app cannot describe itself. This route
 * serves the same document the site serves, with the post's title, excerpt and canonical URL
 * written into the head. Browsers get the normal app on top of it.
 *
 * Deployment note: route `/posts/*` to the API (not to the static host) so this handler runs
 * before the static fallback.
 */
export const previewRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Params: { id: string } }>(
    '/posts/:id',
    { schema: { hide: true } },
    async (request, reply) => {
      const post = await prisma.post.findUnique({
        where: { id: request.params.id },
        select: {
          id: true,
          title: true,
          excerpt: true,
          visibility: true,
          deletedAt: true,
          authorDeleted: true,
          author: { select: { displayName: true } },
        },
      });

      const visible = Boolean(post && !post.deletedAt && post.visibility === 'VISIBLE');
      const shell = await readShell();

      if (!post || !visible) {
        const html = document(shell, {
          title: 'Post not found — DevHive',
          description: 'This post is not available.',
          url: `${siteUrl()}/posts/${encodeURIComponent(request.params.id)}`,
          indexable: false,
        });
        return reply
          .code(404)
          .header('content-type', 'text/html; charset=utf-8')
          .header('cache-control', 'no-store')
          .send(html);
      }

      const author = post.authorDeleted ? 'Developer 404' : (post.author?.displayName ?? 'DevHive');
      const title = `${post.title} — DevHive`;
      const description =
        post.excerpt.trim().length > 0
          ? post.excerpt.trim().slice(0, 200)
          : `A post by ${author} on DevHive.`;

      return reply
        .header('content-type', 'text/html; charset=utf-8')
        .header('cache-control', 'public, max-age=60')
        .send(
          document(shell, {
            title,
            description,
            url: `${siteUrl()}/posts/${post.id}`,
            indexable: true,
          }),
        );
    },
  );
};
