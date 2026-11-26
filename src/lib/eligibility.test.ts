import { mockEligibilityResponse, type EligibilityRequest } from "./eligibility";

const request = (overrides: Partial<EligibilityRequest> = {}): EligibilityRequest => ({
  payerType: "COMMERCIAL",
  memberId: "LKV123456789",
  planName: "PPO Gold",
  coverageActive: true,
  effectiveFrom: new Date("2025-01-01T00:00:00Z"),
  effectiveTo: null,
  serviceDate: new Date("2026-11-26T00:00:00Z"),
  serviceTypeCode: "30",
  ...overrides,
});

describe("mock payer (270/271)", () => {
  it("rejects a Medicare member ID that isn't a valid MBI (AAA 72)", () => {
    const response = mockEligibilityResponse(request({ payerType: "MEDICARE", memberId: "123456789A" }));
    expect(response).toMatchObject({ status: "NOT_FOUND", rejectReasonCode: "72", copayCents: null });
  });

  it("returns 'subscriber not found' for member IDs ending in 000 (AAA 75)", () => {
    expect(mockEligibilityResponse(request({ memberId: "ABC123456000" }))).toMatchObject({
      status: "NOT_FOUND",
      rejectReasonCode: "75",
    });
  });

  it("reports inactive coverage outside the effective dates", () => {
    const ended = request({ effectiveTo: new Date("2026-06-30T00:00:00Z") });
    expect(mockEligibilityResponse(ended).status).toBe("INACTIVE");
    expect(mockEligibilityResponse(request({ coverageActive: false })).status).toBe("INACTIVE");
  });

  it("gives the same member the same benefits every time", () => {
    expect(mockEligibilityResponse(request())).toEqual(mockEligibilityResponse(request()));
  });

  it("returns sane commercial benefits in whole cents", () => {
    const response = mockEligibilityResponse(request());
    expect(response.status).toBe("ACTIVE");
    expect(response.deductibleMetCents!).toBeLessThanOrEqual(response.deductibleCents!);
    expect(response.outOfPocketMetCents!).toBeLessThanOrEqual(response.outOfPocketMaxCents!);
    for (const cents of [response.copayCents, response.deductibleCents, response.deductibleMetCents, response.outOfPocketMetCents]) {
      expect(Number.isSafeInteger(cents)).toBe(true);
    }
  });

  it("uses the ED copay for emergency services (service type 86)", () => {
    const office = mockEligibilityResponse(request({ serviceTypeCode: "50" }));
    const emergency = mockEligibilityResponse(request({ serviceTypeCode: "86" }));
    expect(emergency.copayCents).toBeGreaterThan(office.copayCents!);
  });

  it("models Original Medicare: 20% coinsurance and no out-of-pocket limit", () => {
    const response = mockEligibilityResponse(request({ payerType: "MEDICARE", memberId: "1EG4TE5MK73", planName: null }));
    expect(response).toMatchObject({ status: "ACTIVE", coinsurancePercent: 20, outOfPocketMaxCents: null, planName: "Medicare Part B" });
  });
});
