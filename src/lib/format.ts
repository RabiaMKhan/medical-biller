/** The hospital's local time zone. Server and browser format dates the same way. */
export const HOSPITAL_TIME_ZONE = "America/Chicago";

const dateTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: HOSPITAL_TIME_ZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDateTime(date: Date): string {
  return dateTimeFormat.format(date);
}
