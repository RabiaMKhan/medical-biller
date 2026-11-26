jest.mock("server-only", () => ({}));
jest.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "jest", "x-forwarded-for": "10.0.0.5, 10.0.0.1" }),
}));
const mockCreate = jest.fn();
const mockFindUser = jest.fn();
jest.mock("./db", () => ({
  db: {
    auditLog: { create: (...args: unknown[]) => mockCreate(...args) },
    user: { findUnique: (...args: unknown[]) => mockFindUser(...args) },
  },
}));

import { auditUserAction, recordAudit } from "./audit";

const savedRow = () => mockCreate.mock.calls[0][0].data;

describe("audit log rows name the person who acted", () => {
  beforeEach(() => {
    mockCreate.mockReset();
    mockFindUser.mockReset();
  });

  it("stores the signed-in user's name, role and IP", async () => {
    await auditUserAction(
      { id: "user-1", name: "Maria Lopez", role: "patient_access" },
      { action: "VIEW", entityType: "Patient", entityId: "p-1", patientId: "p-1" },
    );
    expect(savedRow()).toMatchObject({
      userId: "user-1",
      userName: "Maria Lopez",
      userRole: "patient_access",
      ipAddress: "10.0.0.5", // first hop of x-forwarded-for
    });
    expect(mockFindUser).not.toHaveBeenCalled();
  });

  it("looks the name up when a caller passes only the user ID", async () => {
    mockFindUser.mockResolvedValue({ name: "Priya Shah" });
    await recordAudit({ action: "LOGOUT", userId: "user-2" });
    expect(savedRow().userName).toBe("Priya Shah");
  });

  it("leaves the name empty when there is no user (sign-in with an unknown email)", async () => {
    await recordAudit({ action: "LOGIN_FAILED", details: { reason: "unknown_account" } });
    expect(savedRow()).toMatchObject({ userId: null, userName: null });
    expect(mockFindUser).not.toHaveBeenCalled();
  });
});
