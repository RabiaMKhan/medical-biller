/** @jest-environment node */
import { can, isRoleName, ROLE_NAMES } from "./permissions";

describe("role permissions", () => {
  it("has the six hospital roles", () => {
    expect(ROLE_NAMES).toEqual([
      "patient_access",
      "coder",
      "biller",
      "revenue_manager",
      "compliance_auditor",
      "admin",
    ]);
  });

  it("keeps the System Admin away from patient records (minimum necessary)", () => {
    expect(can("admin", { patient: ["read"] })).toBe(false);
    expect(can("admin", { encounter: ["read"] })).toBe(false);
    expect(can("admin", { user: ["create", "ban"] })).toBe(true);
    expect(can("admin", { session: ["revoke"] })).toBe(true);
  });

  it("lets only the Compliance Auditor read the audit log", () => {
    for (const role of ROLE_NAMES) {
      expect(can(role, { auditLog: ["read"] })).toBe(role === "compliance_auditor");
    }
  });

  it("lets only the Revenue Cycle Manager approve write-offs", () => {
    for (const role of ROLE_NAMES) {
      expect(can(role, { adjustment: ["approve"] })).toBe(role === "revenue_manager");
    }
  });

  it("splits duties between coding and billing", () => {
    expect(can("coder", { coding: ["update"] })).toBe(true);
    expect(can("coder", { claim: ["submit"] })).toBe(false);
    expect(can("biller", { claim: ["submit"] })).toBe(true);
    expect(can("biller", { coding: ["update"] })).toBe(false);
  });

  it("lets Patient Access register but not bill", () => {
    expect(can("patient_access", { patient: ["create", "update"], coverage: ["verify"] })).toBe(true);
    expect(can("patient_access", { claim: ["read"] })).toBe(false);
  });

  it("requires every action in a request", () => {
    expect(can("compliance_auditor", { patient: ["read"] })).toBe(true);
    expect(can("compliance_auditor", { patient: ["read", "update"] })).toBe(false);
  });

  it("gives unknown or missing roles nothing", () => {
    expect(can("user", { patient: ["read"] })).toBe(false);
    expect(can(null, { patient: ["read"] })).toBe(false);
    expect(can(undefined, { report: ["read"] })).toBe(false);
    expect(isRoleName("superuser")).toBe(false);
  });
});
