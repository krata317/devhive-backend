import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { resetDatabase } from './setup.js';
import { bearer, createPost, createUser, getApp } from './helpers/app.js';
import { extractOtp, lastMessageFor } from './helpers/mailbox.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { ADMIN_USERNAME } from '../src/config/constants.js';
import { env } from '../src/config/env.js';

const ADMIN_PASSWORD = 'admin-password-123';

const bootstrapAdmin = async (): Promise<void> => {
  await prisma.adminUser.create({
    data: { username: ADMIN_USERNAME, passwordHash: await hashPassword(ADMIN_PASSWORD) },
  });
};

describe('account features', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('publishes the site address for clients', async () => {
    const app = await getApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/config' });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.siteUrl).toBe(env.SITE_URL.replace(/\/+$/, ''));
  });

  it('changes an email only after the new address is verified', async () => {
    const app = await getApp();
    const user = await createUser({ username: 'emailchange', email: 'old@example.com' });
    const next = 'new-address@example.com';

    const request = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/email/request',
      headers: bearer(user.token),
      payload: { email: next },
    });
    expect(request.statusCode).toBe(202);
    expect(lastMessageFor(next)?.subject).toContain('Confirm');

    const code = extractOtp(next);
    const complete = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/email/complete',
      headers: bearer(user.token),
      payload: { email: next, code },
    });
    expect(complete.statusCode).toBe(200);

    const updated = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updated?.email).toBe(next);
    expect(updated?.emailNormalized).toBe(next);
  });

  it('refuses an email change to an address that is already taken', async () => {
    const app = await getApp();
    const user = await createUser({ username: 'emailtaken' });
    await createUser({ username: 'occupied', email: 'occupied@example.com' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/email/request',
      headers: bearer(user.token),
      payload: { email: 'occupied@example.com' },
    });
    expect(response.statusCode).toBe(409);
  });

  it('exports the account as JSON without secrets', async () => {
    const app = await getApp();
    const user = await createUser({ username: 'exporter' });
    await createPost(app, user.token, { title: 'Exportable', text: 'body' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/export',
      headers: bearer(user.token),
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body) as {
      account: { username: string };
      posts: Array<{ title: string }>;
    };
    expect(body.account.username).toBe('exporter');
    expect(body.posts[0]?.title).toBe('Exportable');
    expect(response.body).not.toContain('passwordHash');
    expect(response.body).not.toContain('tokenHash');
  });

  it('extends a session that is close to expiry', async () => {
    const app = await getApp();
    const user = await createUser({ username: 'slider' });

    const session = await prisma.session.findFirst({ where: { userId: user.id } });
    expect(session).toBeTruthy();
    await prisma.session.update({
      where: { id: session!.id },
      data: { expiresAt: new Date(Date.now() + 60_000) },
    });

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: bearer(user.token),
    });
    expect(me.statusCode).toBe(200);

    const updated = await prisma.session.findUnique({ where: { id: session!.id } });
    expect(updated!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 30 * 24 * 60 * 60 * 1000);
  });

  it('requires the fixed operator username to sign in', async () => {
    await bootstrapAdmin();
    const app = await getApp();

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      payload: { username: 'someone-else', password: ADMIN_PASSWORD },
    });
    expect(wrong.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('resets the operator password through the configured email', async () => {
    await bootstrapAdmin();
    const app = await getApp();

    const request = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/password/request',
    });
    expect(request.statusCode).toBe(202);

    const code = extractOtp(env.ADMIN_EMAIL);
    const complete = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/password/complete',
      payload: { code, newPassword: 'a-brand-new-password' },
    });
    expect(complete.statusCode).toBe(200);

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      payload: { username: ADMIN_USERNAME, password: 'a-brand-new-password' },
    });
    expect(login.statusCode).toBe(200);

    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
    });
    expect(oldLogin.statusCode).toBe(401);
  });

  it('rejects an operator password below the twelve-character policy', async () => {
    await bootstrapAdmin();
    const app = await getApp();

    await app.inject({ method: 'POST', url: '/api/v1/admin/auth/password/request' });
    const code = extractOtp(env.ADMIN_EMAIL);

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/password/complete',
      payload: { code, newPassword: 'short123' },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json() as {
      error: { code: string; details?: Array<{ path?: string; message?: string }> };
    };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details?.[0]?.path).toBe('newPassword');
  });

  it('renders link preview metadata and hides removed posts', async () => {
    const app = await getApp();
    const author = await createUser({ username: 'previewer' });
    const post = await createPost(app, author.token, { title: 'Preview me', text: 'Body text' });

    const visible = await app.inject({
      method: 'GET',
      url: `/posts/${post.id}`,
      headers: { accept: 'text/html' },
    });
    expect(visible.statusCode).toBe(200);
    expect(visible.headers['content-type']).toContain('text/html');
    expect(visible.body).toContain('property="og:title" content="Preview me — DevHive"');
    expect(visible.body).toContain('property="og:url"');

    await prisma.post.update({ where: { id: post.id }, data: { visibility: 'HIDDEN' } });

    const hidden = await app.inject({
      method: 'GET',
      url: `/posts/${post.id}`,
      headers: { accept: 'text/html' },
    });
    expect(hidden.statusCode).toBe(404);
    expect(hidden.body).not.toContain('Preview me');
  });
});
