// Two kinds of time in a hospital system:
//
// 1. Date-only values (date of birth, coverage dates, service dates) have no time
//    of day. They are stored as UTC midnight (@db.Date) and handled in UTC.
// 2. Moments (arrival, discharge) are real instants. Staff type and read them on
//    the hospital's wall clock (America/Chicago), whatever time zone the server
//    or browser is in, and daylight saving time is handled here.
import { HOSPITAL_TIME_ZONE } from "./format";

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-03-14" → UTC midnight of that day, or null if it isn't a real calendar date. */
export function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  // Round trip rejects 2026-02-30 (JS would roll it over to March 2).
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? date : null;
}

/** Date-only value → "2026-03-14", the format of <input type="date">. */
export function toDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

const wallClockFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: HOSPITAL_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** What the hospital's wall clock shows at this instant. */
function wallClock(date: Date) {
  const parts = wallClockFormat.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/** Today's date at the hospital, as a date-only value. */
export function hospitalToday(now: Date = new Date()): Date {
  const { year, month, day } = wallClock(now);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Instant → "2026-11-26T09:30" on the hospital clock, for <input type="datetime-local">. */
export function toHospitalDateTimeInput(date: Date): string {
  const c = wallClock(date);
  return `${c.year}-${pad(c.month)}-${pad(c.day)}T${pad(c.hour)}:${pad(c.minute)}`;
}

/** "2026-11-26T09:30" on the hospital clock → the real instant (UTC). */
export function parseHospitalDateTime(value: string): Date | null {
  const match = WALL_CLOCK.exec(value);
  if (!match) return null;
  const day = parseDateOnly(match[1]);
  const [hour, minute] = [Number(match[2]), Number(match[3])];
  if (!day || hour > 23 || minute > 59) return null;

  // Read the wall-clock time as if it were UTC, then shift by the zone's offset at
  // that instant. A second pass corrects guesses that land across a DST change.
  const target = day.getTime() + (hour * 60 + minute) * 60_000;
  let instant = target;
  for (let pass = 0; pass < 2; pass++) {
    const c = wallClock(new Date(instant));
    instant += target - Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute);
  }
  return new Date(instant);
}

/** Age in whole years on a date-only day (defaults to today at the hospital). */
export function ageInYears(dateOfBirth: Date, on: Date = hospitalToday()): number {
  const years = on.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const beforeBirthday =
    on.getUTCMonth() < dateOfBirth.getUTCMonth() ||
    (on.getUTCMonth() === dateOfBirth.getUTCMonth() && on.getUTCDate() < dateOfBirth.getUTCDate());
  return beforeBirthday ? years - 1 : years;
}

/** True when a date-only day falls inside [from, to]; a missing `to` means open-ended. */
export function isWithinDates(day: Date, from: Date, to: Date | null): boolean {
  return day.getTime() >= from.getTime() && (to === null || day.getTime() <= to.getTime());
}
