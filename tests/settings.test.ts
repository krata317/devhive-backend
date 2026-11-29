import { beforeEach, describe, expect, it } from 'vitest';
import { resetDatabase } from './setup.js';
import { bearer, createUser, getApp } from './helpers/app.js';
import { prisma } from '../src/lib/prisma.js';

describe('settings', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('returns defaults for a new account', async () => {
    const user = await createUser({ username: 'defaults' });
    const app = await getApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/settings',
      headers: bearer(user.token),
    });

    expect(response.statusCode).toBe(200);
    const data = response.json().data;
    expect(data.displayMode).toBe('system');
    expect(data.accentColor).toBe('ember');
    expect(data.sectionOrder.discover).toEqual([
      'hackathons',
      'contests',
      'ctf',
      'youtube',
      'open-source',
      'hugging-face',
      'podcasts',
    ]);
    expect(data.sectionOrder.technology).toEqual(['news', 'communities', 'indian-tech']);
    expect(data.notificationPrefs.account.email).toBe(true);
    expect(data.notificationPrefs.social.email).toBe(false);
  });

  it('persists preferences across sessions', async () => {
    const user = await createUser({ username: 'persisted' });
    const app = await getApp();

    const update = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: bearer(user.token),
      payload: {
        displayMode: 'dark',
        accentColor: 'teal',
        sectionOrder: {
          technology: ['indian-tech', 'news', 'communities'],
        },
        notificationPrefs: { social: { email: true } },
      },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().data.displayMode).toBe('dark');

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'persisted', password: user.password },
    });
    const secondSession = login.headers['set-cookie'];
    expect(secondSession).toBeTruthy();

    const read = await app.inject({
      method: 'GET',
      url: '/api/v1/settings',
      headers: bearer(user.token),
    });
    expect(read.json().data.displayMode).toBe('dark');
    expect(read.json().data.accentColor).toBe('teal');
    expect(read.json().data.sectionOrder.technology[0]).toBe('indian-tech');
    expect(read.json().data.notificationPrefs.social.email).toBe(true);
    expect(read.json().data.notificationPrefs.social.onPlatform).toBe(true);
  });

  it('rejects invalid section orders', async () => {
    const user = await createUser({ username: 'invalidorder' });
    const app = await getApp();

    const duplicates = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: bearer(user.token),
      payload: { sectionOrder: { technology: ['news', 'news', 'communities'] } },
    });
    expect(duplicates.statusCode).toBe(400);

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: bearer(user.token),
      payload: { sectionOrder: { technology: ['news'] } },
    });
    expect(missing.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: bearer(user.token),
      payload: { sectionOrder: { nonsense: ['anything'] } },
    });
    expect(unknown.statusCode).toBe(400);
  });

  it('uses the saved section order when listing a tab', async () => {
    const user = await createUser({ username: 'ordered' });
    const app = await getApp();

    await prisma.externalItem.createMany({
      data: [
        {
          sourceKey: 'theverge',
          kind: 'TECHNOLOGY',
          section: 'news',
          externalId: 'theverge:1',
          title: 'News story',
          url: 'https://example.com/1',
          publishedAt: new Date(),
        },
        {
          sourceKey: 'hackernews',
          kind: 'TECHNOLOGY',
          section: 'communities',
          externalId: 'hackernews:1',
          title: 'Community story',
          url: 'https://example.com/2',
          publishedAt: new Date(),
        },
      ],
    });

    await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: bearer(user.token),
      payload: {
        sectionOrder: { technology: ['communities', 'indian-tech', 'news'] },
      },
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/content/technology',
      headers: bearer(user.token),
    });

    const sections = response.json().data.sections as Array<{ key: string }>;
    expect(sections.map((entry) => entry.key)).toEqual(['communities', 'news']);
  });
});
