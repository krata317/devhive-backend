import { execSync } from 'node:child_process';
import { prisma } from '../src/lib/prisma.js';
import { logger } from '../src/lib/logger.js';
import { hashPassword } from '../src/modules/auth/password.js';

/**
 * Prepares the browser-test database and leaves a known account behind.
 *
 * This runs as part of `npm run e2e:serve`, immediately before the API starts, so the schema and
 * the fixture can never disagree with the process that is about to serve them. The database name
 * is checked first: truncating the wrong one would delete real data.
 */
const databaseUrl = process.env.DATABASE_URL ?? '';
if (!databaseUrl.includes('devhive_e2e')) {
  throw new Error(`Refusing to prepare ${databaseUrl || '(no DATABASE_URL)'} — expected devhive_e2e`);
}

execSync('npx prisma migrate deploy', { stdio: 'inherit', env: process.env });

// Every table in the public schema, so a new model is covered without editing a list here.
// Prisma's own migration table is excluded: emptying it makes the next deploy try to create the
// schema a second time.
await prisma.$executeRawUnsafe(`
  DO $$
  DECLARE entry record;
  BEGIN
    FOR entry IN (
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    )
    LOOP
      EXECUTE 'TRUNCATE TABLE ' || quote_ident(entry.tablename) || ' RESTART IDENTITY CASCADE';
    END LOOP;
  END $$;
`);

const account = await prisma.user.create({
  data: {
    email: 'browser@example.com',
    emailNormalized: 'browser@example.com',
    username: 'browser',
    usernameLower: 'browser',
    displayName: 'Browser Test',
    passwordHash: await hashPassword('browser-test-password'),
    settings: { create: {} },
  },
});

await prisma.post.create({
  data: {
    authorId: account.id,
    title: 'A seeded question for the browser tests',
    excerpt: 'This post exists so the feed has something to read before anyone signs in.',
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'This post exists so the feed has something to read.' },
          ],
        },
      ],
    },
    score: 3,
  },
});

await prisma.$disconnect();
logger.info('e2e database ready');
