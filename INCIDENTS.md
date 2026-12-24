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
