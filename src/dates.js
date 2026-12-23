// Calendar arithmetic in the site's own time zone, so a post at 0:30 lands on the right day.

export const zone = (env) => env.TIMEZONE || "Asia/Tokyo";
export const pad = (n) => String(n).padStart(2, "0");

const formatters = new Map();
export function local(ms, tz) {
  if (!formatters.has(tz))
    formatters.set(tz, new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
    }));
  return Object.fromEntries(formatters.get(tz).formatToParts(ms).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
}

/** The moment a local day begins. Months and days may overflow, as in Date.UTC. */
export function startOfDay(year, month, day, tz) {
  const wanted = Date.UTC(year, month - 1, day);
  let ms = wanted;
  // Twice, because the first guess may sit on the other side of a clock change.
  for (let i = 0; i < 2; i++) {
    const l = local(ms, tz);
    ms -= Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute, l.second) - wanted;
  }
  return ms;
}

export const monthKey = ({ year, month }) => `${year}-${pad(month)}`;
export const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const weekday = (year, month, day) => new Date(Date.UTC(year, month - 1, day)).getUTCDay();

/** Reads "2026-12-23 20:51" (or just the day) as a local time. Returns null for anything else. */
export function moment(text, tz) {
  const m = text.match(/^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d))?$/)?.slice(1).map((n) => Number(n ?? 0));
  if (!m || m[1] < 1 || m[1] > 12 || m[2] < 1 || m[2] > daysIn(m[0], m[1]) || m[3] > 23 || m[4] > 59) return null;
  return startOfDay(m[0], m[1], m[2], tz) + (m[3] * 60 + m[4]) * 60000;
}
