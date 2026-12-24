const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function istDayWindow(now = new Date(), daysAgo = 0) {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const day = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() - daysAgo),
  );
  const ymd = day.toISOString().slice(0, 10);
  const start = new Date(`${ymd}T00:00:00.000+05:30`);
  const end = new Date(start.getTime() + DAY_MS);
  return { ymd, start, end };
}
