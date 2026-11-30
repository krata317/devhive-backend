import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { resetDatabase } from './setup.js';
import { bearer, createPost, createReply, createUser, getApp } from './helpers/app.js';

describe('read visibility', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('lets an anonymous reader read a post and its replies', async () => {
    const app = await getApp();
    const author = await createUser({ username: 'bodyauthor' });
    const post = await createPost(app, author.token, { title: 'Body', text: 'public now' });
    await createReply(app, author.token, post.id, 'a reply');

    const detail = await app.inject({ method: 'GET', url: `/api/v1/posts/${post.id}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.title).toBe('Body');

    const replies = await app.inject({ method: 'GET', url: `/api/v1/posts/${post.id}/replies` });
    expect(replies.statusCode).toBe(200);
    expect(replies.json().data).toHaveLength(1);
  });

  it('still refuses to write without an account', async () => {
    const app = await getApp();

    const post = await app.inject({
      method: 'POST',
      url: '/api/v1/posts',
      payload: { title: 'Anonymous post', content: null },
    });
    expect(post.statusCode).toBe(401);

    const vote = await app.inject({
      method: 'POST',
      url: '/api/v1/posts/anything/vote',
      payload: { value: 1 },
    });
    expect(vote.statusCode).toBe(401);
  });

  it('requires an account to search for people', async () => {
    const app = await getApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/users/search?q=a' });
    expect(response.statusCode).toBe(401);
  });

  it('keeps the public feed readable without an account', async () => {
    const app = await getApp();
    const author = await createUser({ username: 'feedauthor' });
    await createPost(app, author.token, { title: 'Public title', text: 'public excerpt' });

    const feed = await app.inject({ method: 'GET', url: '/api/v1/feed' });
    expect(feed.statusCode).toBe(200);
    expect(feed.json().data[0].title).toBe('Public title');
    expect(feed.json().data[0].excerpt).toBe('public excerpt');
  });

  it('hides replies on a post that moderation has hidden', async () => {
    const app = await getApp();
    const author = await createUser({ username: 'hiddenauthor' });
    const reader = await createUser({ username: 'hiddenreader' });
    const post = await createPost(app, author.token, { title: 'Hidden', text: 'body' });
    await createReply(app, reader.token, post.id, 'a reply');

    await prisma.post.update({ where: { id: post.id }, data: { visibility: 'HIDDEN' } });

    const asReader = await app.inject({
      method: 'GET',
      url: `/api/v1/posts/${post.id}/replies`,
      headers: bearer(reader.token),
    });
    expect(asReader.statusCode).toBe(404);

    const asAuthor = await app.inject({
      method: 'GET',
      url: `/api/v1/posts/${post.id}/replies`,
      headers: bearer(author.token),
    });
    expect(asAuthor.statusCode).toBe(200);
  });

  it('keeps follower lists private when the owner hides them', async () => {
    const app = await getApp();
    const owner = await createUser({ username: 'privateowner' });
    const reader = await createUser({ username: 'privatereader' });

    await app.inject({
      method: 'POST',
      url: '/api/v1/users/privateowner/follow',
      headers: bearer(reader.token),
    });

    const open = await app.inject({
      method: 'GET',
      url: '/api/v1/users/privateowner/followers',
      headers: bearer(reader.token),
    });
    expect(open.statusCode).toBe(200);
    expect(open.json().data.length).toBe(1);

    await prisma.userSettings.update({
      where: { userId: owner.id },
      data: {
        profileVisibility: {
          about: true,
          socialLinks: true,
          followers: false,
          following: true,
        },
      },
    });

    const hidden = await app.inject({
      method: 'GET',
      url: '/api/v1/users/privateowner/followers',
      headers: bearer(reader.token),
    });
    expect(hidden.statusCode).toBe(404);

    const ownerView = await app.inject({
      method: 'GET',
      url: '/api/v1/users/privateowner/followers',
      headers: bearer(owner.token),
    });
    expect(ownerView.statusCode).toBe(200);
  });
});
