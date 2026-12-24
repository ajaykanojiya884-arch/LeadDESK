# Incident log

## Bug 1: Late-night leads missing from the morning summary

- **Reported problem:** Leads submitted late at night were missing from the next morning's daily summary.
- **Investigation:** Reviewed `server/lib/digest.js`, the lead timestamp schema in `server/migrations/001_init.sql`, the digest route in `server/app.js`, and the existing Node test setup. Lead timestamps are stored as UTC ISO strings. The old window constructed its start boundary in the host's local timezone and ended at `23:59:59.999` IST inclusively. Neither boundary was independent of runtime timezone and timestamp precision.
- **Root cause:** The summary's date was calculated for IST, but its start boundary depended on the server's local timezone. On hosts configured for UTC, this could omit leads from the first 5.5 hours of the reporting day. The inclusive final-millisecond cutoff was also less reliable than an exclusive next-midnight boundary.
- **Files inspected:** `server/lib/digest.js`, `server/app.js`, `server/migrations/001_init.sql`, `test/leads.test.js`, `test/helpers.js`, `package.json`.
- **Files changed:** `server/lib/digest.js`, `test/digest.test.js`, `package.json`, `INCIDENTS.md`.
- **Technical explanation:** The reporting date is now derived from the IST calendar date, with an explicit UTC interval from IST midnight to the following IST midnight. The query uses `created_at >= start AND created_at < end`, avoiding assumptions about the host timezone or timestamp precision.
- **Fix implemented:** Construct the prior IST calendar day with an explicit `+05:30` offset, derive the exclusive end by adding 24 hours, and query with a half-open interval.
- **Regression tests added:** Exact UTC start/end boundaries, inclusion of leads at IST midnight and late on the reporting day, exclusion at the next IST midnight, and date rollover across a UTC date boundary.
- **Test execution results:** The new tests initially failed on the old end boundary. After the fix, `node --test test/digest.test.js` passed 3/3 and `node --test` passed 8/8. Baseline `npm test` failed because its directory argument was not accepted by Node on Windows; the script now uses automatic test discovery.
- **Remaining limitations:** The digest behavior was verified locally. The live scheduler and production database were not available for deployment-level verification.

## Bug 2: Leads Today counter resets on the live site

- **Reported problem:** The dashboard's Leads Today count could return to zero after an application restart or when a different application instance handled the request.
- **Investigation:** Reviewed the `/api/stats` handler, lead creation path, SQLite connection setup and all database startup scripts, plus the production notes in `README.md`. The counter was held in a variable created by `createApp`; the database opener used a relative path, and the README's hosted-SQLite description did not match the checked-in `node:sqlite` implementation.
- **Root cause:** The counter was process-local and initialized to zero in every app instance rather than calculated from persisted rows. Also, relative database paths depended on the working directory. The code has no hosted database adapter; an AWS Lambda local file cannot provide durable cross-instance storage.
- **Files inspected:** `server/app.js`, `server/db.js`, `server/index.js`, `server/migrate.js`, `server/seed.js`, `server/migrations/001_init.sql`, `README.md`, `test/helpers.js`.
- **Files changed:** `server/app.js`, `server/db.js`, `server/index.js`, `server/migrate.js`, `server/seed.js`, `server/lib/ist.js`, `server/lib/digest.js`, `test/helpers.js`, `test/stats.test.js`, `README.md`, `INCIDENTS.md`.
- **Technical explanation:** The stats endpoint now counts database rows in the current IST calendar-day interval, so it does not depend on which server process accepted the lead. Database paths are anchored to the project when relative, and Lambda startup requires an absolute `DB_PATH` instead of silently selecting a local default.
- **Fix implemented:** Replace the in-memory counter with a date-range count, share IST calendar-window calculation with the digest, normalize database paths, and fail fast when Lambda has no explicit absolute database path.
- **Regression tests added:** Count at IST day boundaries, ensure the count survives closing and reopening a file-backed SQLite database and starting a new API instance, verify stable relative path resolution, and verify Lambda rejects missing database configuration.
- **Test execution results:** The restart test initially failed against the old app counter (`0` instead of `2`). After the fix, `node --test test/stats.test.js` passed 2/2, `npm test` passed 10/10, and the digest/stats selections passed 5/5 under `TZ=UTC`.
- **Remaining limitations:** The production Lambda storage configuration is not accessible here. The guard cannot prove a configured absolute mount is durable or safe for concurrent SQLite writers. This repository's local SQLite implementation does not connect to the hosted service described in the original README; production durability and concurrency remain unverified and require an actual shared-storage/database integration.

## Bug 3: Leads list loads slowly

- **Reported problem:** The leads page took several seconds to load with a few hundred leads.
- **Investigation:** Reviewed the authenticated `/api/leads` route, `LeadList.jsx`, the lead and note schemas, and the migration runner. The route loaded every lead, then ran a separate owner query and note-count query for each row. The UI rendered the complete result at once, and the schema had no indexes for chronological/team listing or note lookup.
- **Root cause:** Unbounded response and rendering work plus two per-lead SQL queries created N+1 database round trips; missing indexes forced scans and sorting.
- **Files inspected:** `server/app.js`, `server/db.js`, `server/migrations/001_init.sql`, `server/migrations/002_notes.sql`, `web/src/LeadList.jsx`, `web/src/api.js`, `web/src/styles.css`, `test/leads.test.js`.
- **Files changed:** `server/app.js`, `server/migrations/004_lead_list_indexes.sql`, `web/src/LeadList.jsx`, `test/list.test.js`, `INCIDENTS.md`.
- **Technical explanation:** The list query now validates `limit`, `offset`, sort, and filter parameters; joins owner and notes in one query; and loads one bounded page. Indexes support default chronology, team chronology, and note lookup. The UI requests 50 leads at a time and loads subsequent pages on demand.
- **Fix implemented:** Add bounded pagination, deterministic whitelisted sorting, optional team/search filters, joined row enrichment, three targeted indexes, and incremental rendering.
- **Regression tests added:** Page boundaries and ordering, team/search filters, owner/note values, invalid sort and offset input, and `EXPLAIN QUERY PLAN` checks that the joined query uses the team chronology and note indexes.
- **Test execution results:** All three new list tests failed before the change (unbounded results, invalid parameters accepted, and full scan/temp sort). After the fix, `node --test test/list.test.js` passed 3/3, `npm test` passed 13/13, and `npm run build` succeeded.
- **Remaining limitations:** No production-sized dataset or live database was available for latency benchmarking; the query plan and response shape were verified against SQLite locally.

## Bug 4: Sales manager can see Accounts team leads

- **Reported problem:** A sales manager could see leads owned by the Accounts team.
- **Investigation:** Reviewed `leadScope`, authentication middleware, and the list, detail, and note API routes. The list route used `leadScope`, but the manager scope returned every lead. Detail reads and note writes queried by lead ID without applying any team scope.
- **Root cause:** Managers were treated like administrators in `leadScope`; ID-based reads and writes did not use the access helper. Invalid roles also fell through to member-style scope instead of being rejected.
- **Files inspected:** `server/lib/access.js`, `server/app.js`, `server/migrations/001_init.sql`, `test/helpers.js`, `test/leads.test.js`.
- **Files changed:** `server/lib/access.js`, `server/app.js`, `test/access.test.js`, `INCIDENTS.md`.
- **Technical explanation:** User configuration is validated after authentication. Managers now query only their own team; members retain team plus owner/unassigned restrictions; admins retain global access. Both lead detail and note creation include the same scoped predicate. Out-of-scope IDs return 404 to avoid confirming another team's records.
- **Fix implemented:** Fail closed on invalid role/team, restrict manager list queries by team, and apply the shared access scope to lead detail and note-write routes.
- **Regression tests added:** Sales and Accounts manager isolation, member ownership/unassigned access, scoped detail and note writes, missing authentication (401), invalid role denial (403), and administrator cross-team access.
- **Test execution results:** The manager list and invalid-role tests failed before the change due to cross-team results and a 200 response for an invalid role. After the fix, `node --test test/access.test.js` passed 3/3 and `npm test` passed 16/16.
- **Remaining limitations:** The application uses a demo `x-user-id` header rather than production-grade authentication; this fix enforces the existing role/team model but does not establish identity securely.

## Bug 5: Lead notes become empty after database migration

- **Reported problem:** Notes displayed as empty after the database migration that introduced `notes.content`.
- **Investigation:** Compared migrations `002_notes.sql` and `003_notes_content.sql` with the migration runner and the detail route/UI that read `content`. Built an isolated in-memory database with the pre-migration schema and realistic note rows; applied migration 003 and observed the new content values remained null.
- **Root cause:** Migration 003 ran `UPDATE notes SET content = body WHERE content IS NOT NULL`. Since the newly added column was null for existing rows, the predicate skipped every legacy note. The runner marked migration 003 applied, so it would not rerun.
- **Files inspected:** `server/migrations/002_notes.sql`, `server/migrations/003_notes_content.sql`, `server/db.js`, `server/app.js`, `web/src/LeadDetail.jsx`, `test/helpers.js`.
- **Files changed:** `server/migrations/005_preserve_note_content.sql`, `test/migrations.test.js`, `README.md`, `INCIDENTS.md`.
- **Technical explanation:** Because migration 003 has already been applied and must remain immutable, migration 005 backfills only null `content` values with `COALESCE(body, '')`. Existing formatted content is not overwritten; an empty legacy body remains a valid empty note.
- **Fix implemented:** Add a forward-only, idempotent migration that safely copies legacy body values into content.
- **Regression tests added:** Create a temporary pre-migration SQLite schema and records, apply migrations in order, verify legacy content and empty notes are preserved, verify preexisting formatted content is unchanged, and verify repeated migration runs do not alter data.
- **Test execution results:** The regression initially failed because migration 005 was missing. After adding it, `node --test test/migrations.test.js` passed 1/1.
- **Remaining limitations:** Migration tests use an isolated temporary/in-memory database. The production database was not available, so migration 005 has not been applied to production.

## Bug 6: Duplicate thank-you messages and duplicate leads

- **Reported problem:** Repeated taps or network retries could create duplicate leads and send duplicate thank-you messages.
- **Investigation:** Reviewed the embedded `EnquiryForm`, lead POST route, `submission_id` schema, database migration runner, and outbox mailer. The form already generated a submission ID but did not lock while submitting; the API sent email before inserting a lead and had no uniqueness constraint, allowing concurrent/retried requests to create and notify separately.
- **Root cause:** The client did not guard repeated submits, and the server treated `submission_id` as ordinary data rather than an idempotency key. The mailer/outbox had no deduplication key.
- **Files inspected:** `web/src/EnquiryForm.jsx`, `server/app.js`, `server/lib/mailer.js`, `server/migrations/001_init.sql`, `server/db.js`, `test/helpers.js`.
- **Files changed:** `web/src/EnquiryForm.jsx`, `server/app.js`, `server/lib/mailer.js`, `server/migrations/006_submission_idempotency.sql`, `test/helpers.js`, `test/idempotency.test.js`, `test/migrations.test.js`, `README.md`, `INCIDENTS.md`.
- **Technical explanation:** Migration 006 preserves lead rows while clearing repeated legacy submission keys, then creates partial unique indexes for non-null lead submission IDs and mail idempotency keys. Lead insertion uses SQLite conflict handling to return the existing ID on retries. The app sends mail using the original stored lead and the same idempotency key on retry; the outbox enforces one message. The form prevents concurrent submits and retains its submission ID in session storage until success.
- **Fix implemented:** Add backend and outbox idempotency, serialize client submissions, persist the retry key for the current browser session, and return 200 with the existing lead ID for a duplicate request.
- **Regression tests added:** Normal and repeated submissions, concurrent requests, retry after an uncertain mail response, legitimate similar enquiries with different IDs, and migration behavior for pre-existing duplicate keys without deleting leads.
- **Test execution results:** Repeated, concurrent, and retry tests failed before the fix; similar-but-distinct enquiries passed. After the fix, idempotency tests passed 5/5, `npm test` passed 22/22, IST tests passed 5/5 under UTC, and the production frontend build succeeded.
- **Remaining limitations:** The checked-in mailer writes to a local outbox; a real external provider is not configured or production-tested. Any future mail transport must honor the supplied idempotency key.
