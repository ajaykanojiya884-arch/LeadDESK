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
