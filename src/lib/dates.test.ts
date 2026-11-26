import {
  ageInYears,
  hospitalToday,
  isWithinDates,
  parseDateOnly,
  parseHospitalDateTime,
  toHospitalDateTimeInput,
} from "./dates";
import { formatDateOnly } from "./format";

const utc = (iso: string) => new Date(iso);

describe("date-only values", () => {
  it("accepts real calendar dates only", () => {
    expect(parseDateOnly("2024-02-29")).toEqual(utc("2024-02-29T00:00:00Z"));
    expect(parseDateOnly("2026-02-29")).toBeNull(); // not a leap year
    expect(parseDateOnly("2026-02-30")).toBeNull();
    expect(parseDateOnly("2026-3-1")).toBeNull();
  });

  it("shows a date of birth on the same day, whatever the time zone", () => {
    // Stored as UTC midnight. Formatted in Chicago time it would read 03/13/1980.
    expect(formatDateOnly(utc("1980-03-14T00:00:00Z"))).toBe("03/14/1980");
  });

  it("counts age from birthdays", () => {
    const dob = utc("2000-11-26T00:00:00Z");
    expect(ageInYears(dob, utc("2026-11-25T00:00:00Z"))).toBe(25);
    expect(ageInYears(dob, utc("2026-11-26T00:00:00Z"))).toBe(26);
  });

  it("treats a missing end date as open-ended", () => {
    const from = utc("2026-01-01T00:00:00Z");
    expect(isWithinDates(utc("2030-06-01T00:00:00Z"), from, null)).toBe(true);
    expect(isWithinDates(utc("2025-12-31T00:00:00Z"), from, null)).toBe(false);
    expect(isWithinDates(utc("2026-03-01T00:00:00Z"), from, utc("2026-02-28T00:00:00Z"))).toBe(false);
  });
});

describe("hospital wall clock (America/Chicago)", () => {
  it("knows today's date at the hospital, not in UTC", () => {
    // 04:00 UTC on Nov 26 is still 10 PM on Nov 25 in Chicago.
    expect(hospitalToday(utc("2026-11-26T04:00:00Z"))).toEqual(utc("2026-11-25T00:00:00Z"));
  });

  it("converts typed times to real instants in winter (CST, UTC-6) and summer (CDT, UTC-5)", () => {
    expect(parseHospitalDateTime("2026-01-15T09:30")).toEqual(utc("2026-01-15T15:30:00Z"));
    expect(parseHospitalDateTime("2026-07-15T09:30")).toEqual(utc("2026-07-15T14:30:00Z"));
  });

  it("picks the first 1:30 AM on the night clocks fall back", () => {
    expect(parseHospitalDateTime("2026-11-01T01:30")).toEqual(utc("2026-11-01T06:30:00Z"));
  });

  it("round-trips through the datetime-local input format", () => {
    const instant = utc("2026-11-26T15:05:00Z");
    expect(toHospitalDateTimeInput(instant)).toBe("2026-11-26T09:05");
    expect(parseHospitalDateTime(toHospitalDateTimeInput(instant))).toEqual(instant);
  });

  it("rejects impossible times", () => {
    expect(parseHospitalDateTime("2026-11-26T24:00")).toBeNull();
    expect(parseHospitalDateTime("2026-02-30T10:00")).toBeNull();
    expect(parseHospitalDateTime("2026-11-26 10:00")).toBeNull();
  });
});
