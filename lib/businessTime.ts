// Reporting periods follow Beef's local business day, not the server's UTC clock.
export const BUSINESS_TZ = "America/Los_Angeles";

type Ymd = { y: number; m: number; d: number; weekday: number };

function partsIn(date: Date, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
      hourCycle: "h23", weekday: "short",
    }).formatToParts(date).map((x) => [x.type, x.value])
  );
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day),
    h: Number(p.hour), min: Number(p.minute), s: Number(p.second),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

function todayIn(tz: string, now = new Date()): Ymd {
  const { y, m, d, weekday } = partsIn(now, tz);
  return { y, m, d, weekday };
}

// UTC instant of 00:00 local time on the given calendar date (day may overflow; Date.UTC normalizes it).
export function zonedMidnight(y: number, m: number, d: number, tz = BUSINESS_TZ): Date {
  const guess = Date.UTC(y, m - 1, d);
  const offsetAt = (t: number) => {
    const p = partsIn(new Date(t), tz);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - t;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t); // second pass settles DST transitions
  return new Date(t);
}

export function reportingPeriods(now = new Date(), tz = BUSINESS_TZ) {
  const { y, m, d, weekday } = todayIn(tz, now);
  const startOfToday = zonedMidnight(y, m, d, tz);
  const startOfThisWeek = zonedMidnight(y, m, d - weekday, tz); // weeks run Sunday-Saturday
  return {
    yesterday: { from: zonedMidnight(y, m, d - 1, tz), to: startOfToday },
    lastWeek: { from: zonedMidnight(y, m, d - weekday - 7, tz), to: startOfThisWeek },
    ytd: { from: zonedMidnight(y, 1, 1, tz), to: now },
  };
}

export function formatDay(date: Date, tz = BUSINESS_TZ) {
  return date.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
}
