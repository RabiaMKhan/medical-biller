/** The hospital's local time zone. Server and browser format dates the same way. */
export const HOSPITAL_TIME_ZONE = "America/Chicago";

const dateTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: HOSPITAL_TIME_ZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

/** A moment (arrival, sign-in) on the hospital clock: "Nov 26, 2026, 9:30 AM". */
export function formatDateTime(date: Date): string {
  return dateTimeFormat.format(date);
}

// Date-only values (DOB, coverage dates) are stored as UTC midnight, so they are
// formatted in UTC. Formatting them in Chicago time would show the day before.
const dateOnlyFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** A date-only value in US format: "03/14/1980". */
export function formatDateOnly(date: Date): string {
  return dateOnlyFormat.format(date);
}

type PersonName = { firstName: string; middleName?: string | null; lastName: string };

/** Hospital style, last name first: "Lopez, Maria A.". */
export function formatPatientName({ firstName, middleName, lastName }: PersonName): string {
  return `${lastName}, ${firstName}${middleName ? ` ${middleName[0]}.` : ""}`;
}

/** "4 h 12 min" between two moments. */
export function formatDuration(from: Date, to: Date): string {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
