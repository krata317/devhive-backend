# DevHive — Backend

The API and background worker behind **DevHive**, a quieter place to keep up with the work of
building software.

It covers accounts and sessions, profiles, Buzz threads, replies and votes; follows and
blocking; report-driven moderation with appeals, warnings and bans; external content across
four tabs; notifications; settings; the operator API; and the jobs that keep content fresh.

The website is the only client today. The API is client-agnostic: browsers authenticate with a
cookie, and any other client can send the same session token as a bearer token.

Reading is open. The feed, a post and its replies, profiles and the content tabs all answer
without a session, which is what lets a link be shared with someone who has no account. Writing
— posting, replying, voting, following, reporting, settings and notifications — needs one.

This document covers local development and the production checklist.

---

## 1. Technology

| Area       | Choice                                                      |
| ---------- | ----------------------------------------------------------- |
| Runtime    | Node.js 20+ (developed on Node 22)                          |
| Language   | TypeScript (ESM, strict)                                    |
| HTTP       | Fastify 5                                                   |
| Validation | Zod, wired into Fastify through `fastify-type-provider-zod` |
| API docs   | `@fastify/swagger` + Swagger UI at `/docs`                  |
| Database   | PostgreSQL 14+ (developed on PostgreSQL 18)                 |
| ORM        | Prisma 6 with committed migrations                          |
| Jobs       | pg-boss 10 (PostgreSQL-backed queue)                        |
| Logging    | Pino (pretty output in development)                         |
| Email      | Nodemailer (SMTP, provider neutral)                         |
| Passwords  | Argon2id (`argon2`)                                         |
| Feeds      | `fast-xml-parser`                                           |
| Tests      | Vitest + Fastify injection                                  |

There are no paid services and no Redis: the stack needs Node.js and PostgreSQL, nothing else.

---

## 2. What you need installed

1. **Node.js 20 or newer** — <https://nodejs.org> (LTS installer). Check with `node -v`.
2. **npm 10 or newer** — ships with Node. Check with `npm -v`.
3. **PostgreSQL 14 or newer** — <https://www.postgresql.org/download/windows/>.
   During installation, remember the password you set for the `postgres` superuser.
4. A terminal. On Windows 11, "Git Bash" or "PowerShell" both work. The commands below use
   `npm`, which behaves the same in either.

Optional, only for the features that need them:

- An OpenAI API key — required for content moderation on **edits** and for report triage.
- A YouTube Data API key — required for the YouTube section in Discover.
- A Gmail account with an App Password — required to send real email.

---

## 3. Create the local database

Open a terminal and connect as the PostgreSQL superuser (it will ask for the password you chose
during installation):

```bash
psql -U postgres -h localhost
```

Then run these three statements:

```sql
CREATE ROLE devhive LOGIN PASSWORD 'choose-a-local-password' CREATEDB;
CREATE DATABASE devhive OWNER devhive;
CREATE DATABASE devhive_test OWNER devhive;
```

`CREATEDB` is needed because Prisma creates a temporary "shadow database" while generating
migrations, and because the test suite needs its own database.

Type `\q` to exit `psql`.

If `psql` is not on your PATH, use the full path, for example:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h localhost
```

### Why a separate `devhive_test` database?

The test suite **truncates every table** between tests. It refuses to run unless the database name
ends with `_test`, so your development data can never be wiped by a test run.

---

## 4. Configure `.env`

Copy the example file:

```bash
cp .env.example .env
```

(On PowerShell: `Copy-Item .env.example .env`.)

Open `.env` and set at least these values:

| Variable            | What to put                                                                         |
| ------------------- | ----------------------------------------------------------------------------------- |
| `DATABASE_URL`      | `postgresql://devhive:choose-a-local-password@localhost:5432/devhive?schema=public` |
| `SESSION_SECRET`    | A random string of 32+ characters                                                   |
| `EMAIL_HASH_SECRET` | A different random string of 32+ characters                                         |
| `MAIL_FROM_ADDRESS` | The address outgoing mail is sent from. Use a domain you control.                   |

Generate secrets quickly with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Run it twice and paste one value into each variable.

Everything else can stay at its default for local development. See section 10 for what each
variable does.

---

## 5. Install dependencies

```bash
npm install
```

---

## 6. Generate Prisma Client and apply migrations

```bash
npm run prisma:generate
npm run prisma:deploy
```

`prisma:deploy` applies the migrations that are already committed in `prisma/migrations/`. This is
the command to use on any machine that should keep its existing data.

During development, after you change `prisma/schema.prisma`, create a new migration with:

```bash
npm run prisma:migrate -- --name describe_your_change
```

This generates SQL, applies it, and regenerates the client. **Never** run `prisma migrate reset`
or `prisma db push --force-reset` against a database that holds data you care about — they drop
the schema. `prisma db push` is also unsafe here because it skips migration history.

Check the state of migrations at any time:

```bash
npm run prisma:status
```

---

## 7. Create the admin account

The operator console has exactly one account. Its username is always **DevHiveAdmin**; only the
password is chosen, once, at creation. The database enforces the single row.

```bash
npm run admin:create -- --password "a-long-admin-password"
```

Rules:

- The password must be at least 12 characters.
- Only one admin can exist. A second row is rejected by the database.
- If you omit `--password`, a random password is generated and printed **once**.

**After creation, the terminal is no longer used for the admin password.** To change or reset it,
open `/admin/login` → "Reset it by email". A six-digit code is sent to `ADMIN_EMAIL` (configured
only in the environment), and entering it sets a new password and signs out every operator
session. The code expires in ten minutes and is rate-limited.

To sign in, open `/admin/login` and enter the username and password.

---

## 8. Start the API and the worker

The API and the worker are two processes running from the same codebase and the same database.
Start both, in two separate terminals.

Terminal 1 — API:

```bash
npm run dev
```

Terminal 2 — worker:

```bash
npm run dev:worker
```

Production-style run (after `npm run build`):

```bash
npm start          # API
npm run start:worker
```

The API listens on <http://localhost:4000>. Verify it:

```bash
curl http://localhost:4000/api/v1/health
```

A healthy response looks like:

```json
{
  "data": {
    "status": "ok",
    "api": { "status": "up" },
    "database": { "status": "up", "latencyMs": 2 },
    "worker": { "status": "up", "lastSeenSecondsAgo": 3 }
  }
}
```

`worker.status` is `down` until `npm run dev:worker` is running. That is expected.

### What the worker does

The worker owns every background task: refreshing the content tabs, sending queued
email, running moderation triage, expiring appeals, purging deleted accounts, cleaning up
notifications and expired tokens, and writing its own heartbeat.

If the worker is not running:

- registration and password-reset codes still work (those emails are sent inline),
- welcome/moderation/notification emails queue up until the worker starts,
- reported posts are moderated inline as a fallback,
- external content never refreshes.

---

## 9. Run the tests

```bash
npm test
```

The suite needs `devhive_test` to exist. It applies migrations automatically, then truncates tables
between tests. It never touches the `devhive` database.

Useful variants:

```bash
npm run test:watch                 # re-run on change
npx vitest run tests/posts.test.ts # one file
```

Tests use mocked external services, a fake mail transport and no API keys, so they run offline.

---

## 10. Environment variables

| Variable                                        | Required | Purpose                                                                                                                              |
| ----------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`                                      | yes      | `development`, `test` or `production`. Controls cookie security and error detail.                                                    |
| `API_HOST` / `API_PORT`                         | yes      | Where Fastify listens. Defaults `0.0.0.0` / `4000`.                                                                                  |
| `LOG_LEVEL`                                     | no       | Pino level. Default `info`.                                                                                                          |
| `SITE_URL`                                      | yes      | Canonical public site address used in emails, appeal links and post URLs. Defaults to `http://localhost:3000` for local development. |
| `WEB_ORIGINS`                                   | yes      | Comma separated CORS/CSRF allowlist for browser clients.                                                                             |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW`          | no       | Global burst protection per IP. Default 300/minute.                                                                                  |
| `TRUST_PROXY`                                   | no       | Trust `X-Forwarded-For`. Enable only behind a reverse proxy you control.                                                             |
| `DATABASE_URL`                                  | yes      | PostgreSQL connection string.                                                                                                        |
| `TEST_DATABASE_URL`                             | no       | Overrides the derived test database URL.                                                                                             |
| `SESSION_SECRET`                                | yes      | 32+ chars. Keys CSRF tokens and keyed hashes.                                                                                        |
| `EMAIL_HASH_SECRET`                             | yes      | 32+ chars. Keys the hashed email used for ban-time registration blocks.                                                              |
| `EMAIL_TRANSPORT`                               | yes      | `smtp` to deliver, `json` to log instead of sending.                                                                                 |
| `SMTP_HOST`                                     | for SMTP | SMTP server, e.g. `smtp.gmail.com`.                                                                                                  |
| `SMTP_PORT`                                     | for SMTP | `587` for STARTTLS, `465` for SSL.                                                                                                   |
| `SMTP_SECURE_MODE`                              | for SMTP | `starttls`, `ssl` or `none`.                                                                                                         |
| `SMTP_USER`                                     | for SMTP | SMTP username (your Gmail address for Gmail).                                                                                        |
| `SMTP_PASSWORD`                                 | for SMTP | SMTP password or Gmail **App Password**.                                                                                             |
| `MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME`          | yes      | Sender identity. For Gmail this must match `SMTP_USER`.                                                                              |
| `OPENAI_API_KEY`                                | optional | Enables moderation triage and post-edit checks.                                                                                      |
| `OPENAI_MODERATION_MODEL`                       | no       | Defaults to `omni-moderation-latest`.                                                                                                |
| `YOUTUBE_API_KEY`                               | optional | Enables the YouTube section in Discover.                                                                                             |
| `LINK_PREVIEW_API_URL` / `LINK_PREVIEW_API_KEY` | optional | Link-preview provider. Leave the key empty to disable lookups.                                                                       |
| `LINK_PREVIEW_DAILY_LIMIT`                      | no       | Maximum provider requests per rolling 24 hours. Default 100.                                                                         |
| `STORAGE_DRIVER`                                | yes      | Storage backend. `local` writes files under `STORAGE_DIR`.                                                                           |
| `STORAGE_DIR`                                   | yes      | Where avatars are written. Default `./var/uploads` (git-ignored).                                                                    |
| `WEB_DIST_DIR`                                  | no       | Built web app used as the document shell for link previews.                                                                          |
| `ENABLE_DOCS`                                   | no       | Serve Swagger UI at `/docs`. Off by default in production.                                                                           |
| `ADMIN_EMAIL`                                   | yes      | Where operator password-reset codes are sent. Change it only here.                                                                   |
| `ADMIN_BOOTSTRAP_PASSWORD`                      | optional | Read only by `npm run admin:create` when `--password` is omitted.                                                                    |

The API refuses to start when a mandatory variable is missing or malformed, and prints exactly
which one is wrong.

### Using a real Gmail account for email

1. Enable 2-Step Verification on the Google account.
2. Create an **App Password** at <https://myaccount.google.com/apppasswords>.
3. Set:

```dotenv
EMAIL_TRANSPORT=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE_MODE=starttls
SMTP_USER=your.address@gmail.com
SMTP_PASSWORD=the-16-character-app-password
MAIL_FROM_ADDRESS=your.address@gmail.com
```

Never use your normal Google password, and never commit `.env`.

With `EMAIL_TRANSPORT=json` nothing is delivered; messages are written to the `EmailDelivery`
table with status `SIMULATED` and the worker logs that delivery was skipped. This is the default
so the project runs before you configure SMTP.

---

## 11. API documentation

- Swagger UI: <http://localhost:4000/docs>
- Raw OpenAPI 3.1 document: <http://localhost:4000/docs/json>

Every JSON route lives under `/api/v1`. The one exception is `GET /posts/:id`, which returns the
web page with link-preview metadata (see below).

Authentication:

- **Browser**: `devhive_session` HTTP-only cookie plus an `x-csrf-token` header for any
  `POST`/`PATCH`/`DELETE` request. The matching `devhive_csrf` cookie is set at login.
- **Non-browser client**: `Authorization: Bearer <session token>`. The token is the same value
  written to `devhive_session` at sign-in. Bearer requests do not need CSRF tokens.

### Route map

| Area             | Routes                                                                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authentication   | `POST /auth/register/request-otp`, `/auth/register/verify-otp`, `/auth/register/complete`, `/auth/login`, `/auth/logout`, `/auth/password/change`, `/auth/password/reset/{request,verify,complete}`, `/auth/email/{request,complete}`, `GET /auth/export`, `/auth/account-deletion/{request,confirm,cancel}` |
| Sessions         | `GET /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `DELETE /auth/sessions`                                                                                                                                                                                                                   |
| Users            | `GET /users/:username`, `GET /users/search`, `PATCH /users/me`, `GET /users/:username/{posts,followers,following}`, `POST / DELETE /users/:username/{follow,block}`, `GET /users/me/blocked`, `GET /users/deleted`                                                                                           |
| Buzz             | `GET /feed`, `POST /posts`, `GET / PATCH / DELETE /posts/:id`, `POST /posts/:id/vote`, `GET / POST /posts/:id/replies`, `DELETE /replies/:id`                                                                                                                                                                |
| Moderation       | `POST /posts/:id/report`, `GET /appeals/:token`, `POST /appeals/:token`                                                                                                                                                                                                                                      |
| External content | `GET /content/:tab`, `GET /content/:tab/:section` (add `?q=` to the first for title search)                                                                                                                                                                                                                  |
| Notifications    | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `DELETE /notifications/:id`                                                                                                                                                         |
| Settings         | `GET /settings`, `PATCH /settings`                                                                                                                                                                                                                                                                           |
| Media            | `GET /media/avatars/:id`                                                                                                                                                                                                                                                                                     |
| Meta             | `GET /config`                                                                                                                                                                                                                                                                                                |
| Admin            | `POST /admin/auth/login`, `POST /admin/auth/logout`, `GET /admin/auth/me`, `POST /admin/auth/password/{request,complete}`, `GET /admin/{overview,users,users/:id,moderation/cases,moderation/cases/:id/decision,sources,sources/:key/refresh,health,jobs,audit-logs}`, `DELETE /admin/audit-logs`            |
| Health           | `GET /health`, `GET /health/live`                                                                                                                                                                                                                                                                            |
| Link previews    | `GET /posts/:id` (outside `/api/v1`, returns HTML with Open Graph tags)                                                                                                                                                                                                                                      |

List endpoints return `{ "data": [...], "meta": { ... } }`; single resources return
`{ "data": { ... } }`. Errors always return `{ "error": { "code", "message", "details?" } }`.

---

## 12. External integrations

### What is fetched

Every tab is a group of sections, and every section is a group of sources. Adding a source means
adding one entry to `src/modules/external/sources/feeds.ts` (or a dedicated adapter) that writes
into an existing tab and section.

| Tab             | Section               | Sources                                                                                                                            |
| --------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Discover**    | Hackathons            | Brabble                                                                                                                            |
|                 | Coding Contests       | LeetCode, CodeChef, Codeforces (their own APIs)                                                                                    |
|                 | CTF                   | CTFtime                                                                                                                            |
|                 | YouTube               | Trending Science & Technology for US, IN, GB, CA, AU and SG, merged into one list, de-duplicated, clips under five minutes dropped |
|                 | Open Source Trends    | GitHub repository search                                                                                                           |
|                 | Hugging Face          | Trending models and most-downloaded datasets                                                                                       |
|                 | Podcasts              | The Changelog, Software Engineering Daily, Software Engineering Radio, InfoQ, freeCodeCamp, Syntax                                 |
| **Technology**  | News                  | The Verge, TechCrunch, The Register, Ars Technica, MIT Technology Review, IEEE Spectrum, 404 Media                                 |
|                 | Communities           | Hacker News, Lobsters, The New Stack, Stack Overflow Blog                                                                          |
|                 | Indian Tech           | Google News India, Inc42, YourStory, Entrackr                                                                                      |
| **Development** | Software Architecture | Martin Fowler, The Pragmatic Engineer, Netflix TechBlog                                                                            |
|                 | Developer Platforms   | Cloudflare, Google Cloud, AWS What's New, Microsoft DevBlogs, Google Developers, NVIDIA                                            |
|                 | AI Engineering        | OpenAI, Hugging Face Blog, Simon Willison, AWS Machine Learning                                                                    |
|                 | Research Labs         | Google DeepMind, Google Research, Microsoft Research, Apple Machine Learning, BAIR, The Gradient                                   |
|                 | Research Papers       | arXiv (cs.AI, cs.LG, cs.CL, cs.CV) and Papers with Code                                                                            |
| **Security**    | News                  | BleepingComputer, The Hacker News, Krebs on Security                                                                               |
|                 | Threat Intelligence   | Cisco Talos, Palo Alto Unit 42, Google Project Zero, SANS Internet Storm Center                                                    |
|                 | Advisories            | CISA, CERT/CC                                                                                                                      |

Section limits: **Discover 30**, **Technology 60**, **Development 60**, **Security 40**.
The tab endpoint previews four items per section in Discover, five in Development and six elsewhere;
`?preview=` overrides that for any client, and `?q=` widens it to fifty while searching. The
worker keeps the newest items per section, prunes the rest, and refreshes each tab on its own
schedule (Discover and Technology every 30 minutes, Development hourly, Security every 30
minutes).

Feeds are parsed as RSS 2.0, Atom or RDF. Titles and descriptions wrapped in `CDATA` are unwrapped
and stripped of markup, and large feeds are cut to their newest entries before parsing.

### Need a key or account

| Integration       | Needs                  | Without it                                                                                                              |
| ----------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Report moderation | `OPENAI_API_KEY`       | Reports are recorded, the case stays `PROVIDER_FAILED`, the post stays visible and the job retries. Nothing is deleted. |
| Post editing      | `OPENAI_API_KEY`       | Edits are refused with HTTP 503, because an edited post must pass a content check before it becomes visible.            |
| YouTube           | `YOUTUBE_API_KEY`      | The YouTube source records a failure and the section is hidden when empty.                                              |
| Email             | SMTP settings          | `EMAIL_TRANSPORT=json` records deliveries without sending.                                                              |
| Link previews     | `LINK_PREVIEW_API_KEY` | Previews are skipped; feed metadata is used and missing fields stay empty.                                              |

### Link previews (linkpreview.net)

News uses feed metadata first. A preview is requested **only** when a feed item is missing its
summary or its image, and only for article sections — never for Buzz posts.

1. Create a free account at <https://www.linkpreview.net/> and copy the API key.
2. Set it in `.env`:

```dotenv
LINK_PREVIEW_API_URL=https://api.linkpreview.net/
LINK_PREVIEW_API_KEY=your-key
LINK_PREVIEW_DAILY_LIMIT=100
```

3. Restart the worker so the next refresh picks it up.

How the integration behaves:

- Request shape: `GET https://api.linkpreview.net/?q=<percent-encoded url>` with the
  `X-Linkpreview-Api-Key` header, exactly as documented.
- Successful results are cached in `LinkPreviewCache` for 7 days, so repeat refreshes cost nothing.
- At most 8 lookups per source per refresh, at most one per host (the provider allows 1 request
  per second per domain), and `LINK_PREVIEW_DAILY_LIMIT` requests per rolling 24 hours in total.
  Raise the limit only if your plan allows it.
- Provider errors degrade quietly: `401`/`403` logs "API key was rejected", `423` (robots.txt),
  `426` (per-domain limit), `429` (quota) and `503` are logged and the item keeps whatever the feed
  provided. No post or article is ever removed because a preview failed.

### Why shared DevHive links do not use the preview API

The preview API reads metadata **from other websites**; it cannot make a DevHive link unfurl
somewhere else. When a post link is pasted into a chat, the chat's own crawler fetches the DevHive
URL and reads the Open Graph tags **in that page**. That is why `GET /posts/:id` serves the app
shell with those tags injected, and why `/posts/*` must be routed to the API in production. Using a
third-party API here would add a dependency and a cost without changing what the crawler sees.

---

## 13. Project layout

```text
backend/
├── prisma/
│   ├── schema.prisma           # data model
│   └── migrations/             # committed SQL migrations
├── src/
│   ├── app.ts                  # Fastify instance, plugins, route registration
│   ├── server.ts               # API entry point
│   ├── worker.ts               # worker entry point
│   ├── config/                 # env validation, constants
│   ├── lib/                    # prisma, logger, errors, crypto, SSRF, rich text, rate limits
│   ├── plugins/                # user auth (cookie + bearer + CSRF), admin auth
│   ├── modules/
│   │   ├── auth/               # registration, login, sessions, password reset, deletion
│   │   ├── users/              # profiles, avatars, follows, blocks
│   │   ├── posts/              # posts, feed, votes, replies, reposts
│   │   ├── moderation/         # reports, provider, cases, appeals, warnings, bans
│   │   ├── external/           # feed parsing, source adapters, caching, pagination
│   │   ├── notifications/      # in-app notifications
│   │   ├── settings/           # user preferences
│   │   ├── email/              # templates + Nodemailer transport
│   │   ├── storage/            # local storage driver and generated bug avatars
│   │   ├── admin/              # admin API, audit log
│   │   └── health/             # health endpoints
│   ├── jobs/                   # pg-boss bootstrap, queues, schedules, handlers
│   └── cli/                    # admin bootstrap and password change
├── tests/                      # Vitest suites + helpers
├── .env.example
├── .gitignore
└── README.md
```

---

## 14. Behaviour worth knowing

- **Registration** is two-phase: email OTP (10 minutes, single use, resend invalidates the old
  code) then username/display name/password. The username can never change.
- **Sessions** are opaque random tokens; only a SHA-256 hash is stored. Lifetime is 90 days and
  extends automatically: an active session is renewed at most once a day, so a reader is not
  signed out mid-use. Password changes and password resets revoke every session.
- **Email changes** require a code sent to the **new** address; the old address keeps working
  until it is confirmed. Other sessions are revoked, the current one stays signed in.
- **Data export** is available from Settings → Account, or `GET /auth/export`, as a JSON file.
- **The operator password** can only be changed from `/admin/login` → "Reset it by email"; the
  code goes to `ADMIN_EMAIL`. The terminal sets it once, at creation.
- **Login throttling** counts failures per (identifier, IP) pair, so an attacker cannot lock a
  victim out from a different address. Five failures in 30 minutes trigger a one-hour cooldown.
- **Votes** are serialised per post with a row lock inside a transaction that also recomputes the
  denormalised score, so concurrent votes cannot drift.
- **Replies** are capped at 10 per user per root post. The check runs under a PostgreSQL advisory
  lock keyed by (post, author), so concurrent requests cannot exceed the cap. Deleting a reply
  frees its slot.
- **Posts** are capped at 5 per user per hour including reposts; replies are not counted.
- **Moderation is report-driven.** New posts publish immediately and are never checked up front.
  A report opens a case and the text is checked against per-category score thresholds. Every
  threshold sits below `0.4`, graded by severity from `0.15` (`sexual/minors`) through `0.36`
  (`harassment`) to a `0.38` default for any category the provider reports without its own entry.
  - If it passes, the post stays public and **the case and its reports are deleted**: no
    notification, no audit entry, nothing in the admin console. That revision is then left alone
    for `REPORT_RECHECK_COOLDOWN_HOURS` (6h), so reports cannot be used to drive repeated checks.
  - If it fails, the post is hidden, the author is notified privately and receives a seven-day
    appeal link.
  - An appeal is the only thing that reaches a moderator. `/admin/moderation/cases` and the
    dashboard counters are restricted to cases with `appealedAt` set, so automated outcomes never
    appear in the admin portal.
  - A post that is not appealed is **deleted permanently** with its replies, votes, mentions,
    reports and reposts, and the case is deleted with it: the warning is the only record kept.
  - A rejected appeal removes the post the same way, but keeps the case (detached, with a title
    snapshot) for 30 days so the decision can be reviewed.
- **Reports target a revision.** Editing a post increments its version, so a post that was
  already reviewed can be reported again. Duplicate reports for the same revision are rejected
  while its case is open, and a cleared revision is not re-checked during the cooldown.
- **Report limits.** 20 per hour per client at the route, plus `REPORT_DAILY_LIMIT` (25) per
  account per day; exceeding either returns 429.
- **Retention.** Resolved cases, their reports and their audit entries are deleted 30 days after
  the decision. Author-deleted posts stay as placeholders only while a reply or repost references
  them; after 30 days with nothing attached they are deleted too.
- **Warnings** stay active for 150 days. Two active warnings trigger a one-day ban, then 3, 7, 14,
  30, 60 days, and a permanent ban from the eighth warning.
- **Account deletion** starts a 7-day recovery window, revokes sessions, and afterwards anonymises
  posts as **Developer 404**, releases the username and deletes personal data.
- **Timestamps** are stored as `timestamptz` in UTC. The API returns ISO-8601 strings; clients
  convert to the user's timezone.

---

## 15. Troubleshooting

| Symptom                                             | Cause and fix                                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Invalid environment configuration: - DATABASE_URL` | `.env` is missing or not in `backend/`. Copy `.env.example` to `.env`.                                             |
| `Can't reach database server at localhost:5432`     | PostgreSQL is not running. Start the service (`services.msc` → `postgresql-x64-18`).                               |
| `password authentication failed for user "devhive"` | The password in `DATABASE_URL` does not match the role. Re-run `ALTER ROLE devhive PASSWORD '...';` as `postgres`. |
| `database "devhive" does not exist`                 | Run the `CREATE DATABASE` statements from section 3.                                                               |
| Prisma shadow database error                        | The `devhive` role needs `CREATEDB`. Run `ALTER ROLE devhive CREATEDB;` as `postgres`.                             |
| Tests refuse to run                                 | The test database name must end with `_test`. Check `DATABASE_URL`/`TEST_DATABASE_URL`.                            |
| `/api/v1/health` shows `worker: down`               | Start `npm run dev:worker`.                                                                                        |
| No emails arrive                                    | `EMAIL_TRANSPORT=json` does not send. Configure SMTP or check `EmailDelivery` rows.                                |
| A content section is empty                          | The worker has not refreshed yet. Wait for the first scheduled run or force a refresh from the admin console.      |
| Editing a post returns 503                          | `OPENAI_API_KEY` is not configured; edits require a content check.                                                 |
| `EADDRINUSE :4000`                                  | Another process uses the port. Change `API_PORT` or stop the other process.                                        |

---

## 16. Production checklist

The release-specific command sheet lives beside the repositories, in
`devhive/DEPLOYMENT_COMMANDS.txt`.

Everything below is configuration. No code changes are needed when the domain changes.

1. **One domain.** Serve the built web app and the API from the same host. The client calls
   `/api/v1` on its own origin, so nothing needs to be configured in the frontend.
2. **Proxy rules.** Send `/api/*` to the API process, and send `/posts/*` to the API as well so
   link previews work. Everything else can be served as static files with an `index.html`
   fallback.
3. **Environment.** Set `SITE_URL` to the public origin, `WEB_ORIGINS` to the same origin,
   `TRUST_PROXY=true`, `MAIL_FROM_ADDRESS`, and `ADMIN_EMAIL`. `ENABLE_DOCS` is off by default in
   production.
4. **Headers.** The API already sets `X-Content-Type-Options`, `X-Frame-Options`,
   `Referrer-Policy`, `Permissions-Policy`, HSTS (when secure) and a Content-Security-Policy.
   Mirror them on the static host, for example:

   ```nginx
   add_header Content-Security-Policy "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; script-src 'self'; connect-src 'self' https:" always;
   ```

5. **Migrations and the operator.** Run `npm run prisma:deploy`, then `npm run admin:create`.
6. **Worker.** Run `npm run start:worker` alongside `npm start`; without it, content never
   refreshes and queued email never leaves.

Changing `SITE_URL` is enough to move every link the product produces — emails, appeal links,
post URLs, previews and share links — because the web client reads it from `GET /api/v1/config`
at runtime.

---

## 17. Data loss risk — no automated backups

**This project has no automated database backups.** That is an explicit product decision, and it
applies after public launch as well.

Consequences you are accepting:

- A dropped database, a failed migration, a disk failure, an accidental `DELETE`, or a lost
  hosting volume means **permanent, unrecoverable data loss**.
- Prisma migrations preserve data when they are additive, but a destructive migration (dropping a
  column or table) destroys that data immediately and irreversibly.
- `prisma migrate reset` and `prisma db push --force-reset` wipe the schema and all rows.

If you later want protection, the cheapest options are a scheduled `pg_dump` to a machine you
control, or the free tier of a managed PostgreSQL provider. Nothing in this repository does that
for you.
