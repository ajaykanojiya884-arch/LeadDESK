# Lead Desk

Lead Desk collects enquiries from the contact forms on client websites, lists them for the sales and accounts teams, and emails the sales head a summary of the previous day's leads every morning.

## Requirements

- Node.js 22.13 or later (the app uses the built-in `node:sqlite` module)
- npm

No accounts, API keys or paid services are needed.

## Setup

```bash
npm install
npm run seed      # creates data/lead-desk.db with sample users and leads
```

Run the API and the web app in two terminals:

```bash
npm run server    # API on http://localhost:4000
npm run web       # web app on http://localhost:5173
```

Run the tests:

```bash
npm test
```

## Using the app

There is no login screen. Pick a user from the "Signed in as" menu at the top; the web app sends that user's id in the `x-user-id` header.

| User | Role | Team |
|---|---|---|
| Asha Rao | admin | sales |
| Ravi Menon | manager | sales |
| Meera Shah | manager | accounts |
| Kabir Singh | member | sales |
| Neha Iyer | member | accounts |

The "Enquiry form" page is the same form that is embedded on client websites.

The form reuses a session-stored `submission_id` across retries. API clients should send the same non-empty ID when retrying a request; production mail transports should deduplicate using the `idempotencyKey` supplied by the API.

Emails are not really sent. They are written to the `outbox` table, so you can see them with any SQLite viewer or with:

```bash
node -e "const {DatabaseSync}=require('node:sqlite');console.table(new DatabaseSync('data/lead-desk.db').prepare('select * from outbox order by id desc limit 10').all())"
```

## Project layout

```
server/
  app.js              routes
  db.js               database connection and migration runner
  migrate.js          applies pending migrations (npm run migrate)
  seed.js             sample data
  lib/access.js       who can see which leads
  lib/digest.js       daily lead summary
  lib/mailer.js       email sending
  migrations/         SQL migrations, applied in name order
web/src/              React app
test/                 tests (node:test)
```

## Database changes

Add a new numbered file to `server/migrations/`. The runner records each applied file in `schema_migrations` and never runs it again, so a migration that has already run in production must not be edited.

Run `npm run migrate` to apply pending migrations to the configured `DB_PATH` before deployment, and back up the database first. Migration `005` backfills `notes.content` from legacy `notes.body` only where `content` is null, preserving existing non-null content.

Migration `006` enforces unique non-null lead submission IDs and mail idempotency keys. If older data contains repeated submission IDs, it retains every lead and clears the repeated key from all but the earliest lead.

## Database configuration

Local runs use `data/lead-desk.db`, resolved relative to the project rather than the shell's current directory. Set `DB_PATH` to choose another SQLite file; relative values are also resolved from the project root.

When running on AWS Lambda, `DB_PATH` must be an absolute path on durable shared storage. The application now refuses to start with Lambda's implicit local path, but it cannot verify that a configured mount is durable or safely shared by concurrent instances. This project currently uses Node's local `node:sqlite` API; it does not contain a client for a hosted/network SQLite service. Lambda's instance-local filesystem is ephemeral, so production persistence and SQLite concurrency must be verified against the actual configured storage before deployment.

## Production

- The API is reported to run on AWS Lambda in the Mumbai region (ap-south-1). Time calculations explicitly use IST and do not rely on the server's local timezone.
- Lambda runs several copies of the API at the same time and routes each request to any of them. Copies that sit idle are frozen and later shut down.
- Configure a durable shared database before deploying; the checked-in API opens a local SQLite file, not a hosted database service.
- A scheduler calls `POST /api/internal/digest` every day at 9:00 AM IST.
- The enquiry form is embedded on several client websites. Mobile users on slow connections often tap Send more than once.
- The original deployment reported migrations `001` to `003` as applied. Migrations `004` to `006` added by this work were verified locally only and must be applied to the configured production database after a backup.
