/**
 * @jest-environment node
 */
import { PDFDocument } from "pdf-lib";
import { claimDocument, day, NPI } from "./fixtures";
import { renderCms1500, renderUb04 } from "./pdf";

jest.mock("server-only", () => ({}));

describe("claim PDFs", () => {
  it("renders a one-page UB-04", async () => {
    const bytes = await renderUb04(claimDocument());
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("puts 6 lines on each CMS-1500 page, like the paper form", async () => {
    const lines = Array.from({ length: 8 }, (_, i) => ({
      lineNumber: i + 1,
      revenueCode: null,
      description: "Office visit",
      procedureCode: "99213",
      modifiers: [],
      serviceDate: day("2026-11-20"),
      units: 1,
      chargeCents: 15_000,
      diagnosisPointers: [1],
    }));
    const claim = claimDocument({
      type: "PROFESSIONAL",
      placeOfServiceCode: "22",
      totalChargeCents: 120_000,
      lines,
      rendering: { firstName: "Ann", lastName: "Lee", credential: "MD", npi: NPI.doctor, taxonomyCode: "207Q00000X" },
    });
    expect((await PDFDocument.load(await renderCms1500(claim))).getPageCount()).toBe(2);
  });
});
