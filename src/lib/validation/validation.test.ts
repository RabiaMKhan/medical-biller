import { z } from "zod";
import { toHospitalDateTimeInput } from "../dates";
import { coverageSchema, memberIdProblem } from "./coverage";
import { dischargeSchema, encounterSchema } from "./encounter";
import { patientSchema } from "./patient";

const fieldErrors = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;

const patient = {
  firstName: "Maria",
  middleName: "",
  lastName: "O'Neil-Lopez",
  dateOfBirth: "1980-03-14",
  sex: "F",
  ssnLast4: "",
  phone: "1-217-555-0123",
  email: "Maria.Lopez@Example.com",
  addressLine1: "12 Main St",
  addressLine2: "",
  city: "Springfield",
  state: "IL",
  zip: "62701",
};

describe("patientSchema", () => {
  it("cleans valid input for the database", () => {
    const values = patientSchema.parse(patient);
    expect(values.phone).toBe("(217) 555-0123");
    expect(values.email).toBe("maria.lopez@example.com");
    expect(values.middleName).toBeNull(); // empty → NULL, not ""
    expect(values.dateOfBirth).toEqual(new Date("1980-03-14T00:00:00Z"));
  });

  it("refuses a full SSN, a future birth date and a bad ZIP", () => {
    const result = patientSchema.safeParse({ ...patient, ssnLast4: "123456789", dateOfBirth: "2999-01-01", zip: "6270" });
    expect(result.success).toBe(false);
    const errors = fieldErrors(result.error!);
    expect(Object.keys(errors).sort()).toEqual(["dateOfBirth", "ssnLast4", "zip"]);
  });

  it("rejects names with digits or symbols", () => {
    expect(patientSchema.safeParse({ ...patient, firstName: "M4ria" }).success).toBe(false);
  });
});

const coverage = {
  payerId: "0196f1c4-7d1e-7a3b-9c2d-1e2f3a4b5c6d",
  priority: "PRIMARY",
  memberId: "lkv123456789",
  groupNumber: "",
  planName: "",
  subscriberRelationship: "SELF",
  subscriberFirstName: "",
  subscriberLastName: "",
  subscriberDateOfBirth: "",
  effectiveFrom: "2026-01-01",
  effectiveTo: "",
};

describe("coverageSchema", () => {
  it("upper-cases the member ID", () => {
    expect(coverageSchema.parse(coverage).memberId).toBe("LKV123456789");
  });

  it("needs subscriber details when the patient isn't the policy holder", () => {
    const result = coverageSchema.safeParse({ ...coverage, subscriberRelationship: "CHILD" });
    expect(Object.keys(fieldErrors(result.error!)).sort()).toEqual([
      "subscriberDateOfBirth",
      "subscriberFirstName",
      "subscriberLastName",
    ]);
  });

  it("rejects an end date before the start date", () => {
    const result = coverageSchema.safeParse({ ...coverage, effectiveTo: "2025-12-31" });
    expect(fieldErrors(result.error!).effectiveTo).toBeDefined();
  });

  it("checks Medicare member IDs against the MBI format", () => {
    expect(memberIdProblem("MEDICARE", "123456789A")).not.toBeNull();
    expect(memberIdProblem("MEDICARE", "1EG4TE5MK73")).toBeNull();
    expect(memberIdProblem("COMMERCIAL", "123456789A")).toBeNull();
  });
});

describe("encounter schemas", () => {
  const encounter = {
    type: "EMERGENCY",
    departmentId: "0196f1c4-7d1e-7a3b-9c2d-1e2f3a4b5c6d",
    attendingProviderId: "0196f1c4-7d1e-7a3b-9c2d-1e2f3a4b5c6e",
    arrivedAt: toHospitalDateTimeInput(new Date(Date.now() - 60 * 60_000)),
    chiefComplaint: "Chest pain",
    admissionTypeCode: "1",
    pointOfOriginCode: "1",
  };

  it("accepts a normal ED registration", () => {
    expect(encounterSchema.safeParse(encounter).success).toBe(true);
  });

  it("refuses arrival times in the future or over 30 days ago", () => {
    const future = toHospitalDateTimeInput(new Date(Date.now() + 2 * 60 * 60_000));
    const old = toHospitalDateTimeInput(new Date(Date.now() - 40 * 24 * 60 * 60_000));
    expect(encounterSchema.safeParse({ ...encounter, arrivedAt: future }).success).toBe(false);
    expect(encounterSchema.safeParse({ ...encounter, arrivedAt: old }).success).toBe(false);
  });

  it("only accepts real UB-04 codes", () => {
    expect(encounterSchema.safeParse({ ...encounter, admissionTypeCode: "4" }).success).toBe(false); // newborn: inpatient only
    const now = toHospitalDateTimeInput(new Date());
    expect(dischargeSchema.safeParse({ dischargedAt: now, dischargeStatusCode: "99" }).success).toBe(false);
    expect(dischargeSchema.safeParse({ dischargedAt: now, dischargeStatusCode: "01" }).success).toBe(true);
  });
});
