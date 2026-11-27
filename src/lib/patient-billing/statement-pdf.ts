// Patient statement PDF (US Letter). Plain language, the amount due up front, a line per
// visit showing what insurance did, a financial assistance notice, and a tear-off stub to
// mail back with a check. The address block sits where a window envelope shows it.
import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDateOnly, formatDateTime } from "../format";
import { formatCents } from "../money";
import { noticeLabel } from "./rules";
import type { StatementDocument } from "./statement";

const W = 612;
const H = 792;
const M = 48;
const INK = rgb(0.13, 0.15, 0.18);
const MUTED = rgb(0.42, 0.45, 0.5);
const ACCENT = rgb(0.06, 0.36, 0.45);
const RULE = rgb(0.82, 0.84, 0.87);
const ROWS_PER_PAGE = 12;

type Fonts = { regular: PDFFont; bold: PDFFont };

// The standard PDF fonts are ASCII only: map the few typographic marks we use, drop accents.
const ascii = (text: string) =>
  text
    .replace(/[·–—]/g, "-")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "");

class Writer {
  constructor(
    private page: PDFPage,
    private fonts: Fonts,
  ) {}
  text(value: string, x: number, top: number, options: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; right?: boolean } = {}) {
    const size = options.size ?? 9;
    const font = options.bold ? this.fonts.bold : this.fonts.regular;
    const clean = ascii(value);
    const width = font.widthOfTextAtSize(clean, size);
    this.page.drawText(clean, { x: options.right ? x - width : x, y: H - top - size, size, font, color: options.color ?? INK });
  }
  line(top: number, from = M, to = W - M, color = RULE, thickness = 0.7, dashed = false) {
    this.page.drawLine({ start: { x: from, y: H - top }, end: { x: to, y: H - top }, color, thickness, dashArray: dashed ? [4, 3] : undefined });
  }
  box(x: number, top: number, width: number, height: number, fill?: ReturnType<typeof rgb>) {
    this.page.drawRectangle({ x, y: H - top - height, width, height, borderColor: RULE, borderWidth: 0.8, color: fill });
  }
}

const NOTICE_MESSAGE: Record<number, string> = {
  1: "Your insurance has processed these visits. Please pay the amount due by the due date.",
  2: "Second notice: we haven't received your payment. Please pay now or call us to set up a payment plan.",
  3: "Final notice: please pay or call us before the due date to avoid further collection activity.",
};

export async function renderStatement(doc: StatementDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts: Fonts = { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const pages = Array.from({ length: Math.max(1, Math.ceil(doc.visits.length / ROWS_PER_PAGE)) }, (_, i) => doc.visits.slice(i * ROWS_PER_PAGE, (i + 1) * ROWS_PER_PAGE));
  const patientName = [doc.patient.firstName, doc.patient.middleName, doc.patient.lastName].filter(Boolean).join(" ");
  const label = noticeLabel(doc.noticeNumber);
  pdf.setTitle(`${label} ${doc.statementNumber}`);
  pdf.setProducer("Medical Biller (demo)");

  pages.forEach((visits, pageIndex) => {
    const w = new Writer(pdf.addPage([W, H]), fonts);
    const f = doc.facility;

    // ── Header: hospital and statement details ──
    w.text(f.name, M, 40, { size: 14, bold: true, color: ACCENT });
    w.text(`${f.addressLine1}, ${f.city}, ${f.state} ${f.zip}`, M, 58, { color: MUTED });
    w.text(`Billing questions: ${f.phone}, Monday to Friday 8 am to 5 pm`, M, 70, { color: MUTED });
    w.text(label.toUpperCase(), W - M, 40, { size: 14, bold: true, right: true, color: doc.noticeNumber >= 3 ? rgb(0.7, 0.12, 0.12) : INK });
    const details: [string, string][] = [
      ["Statement no.", doc.statementNumber],
      ["Statement date", formatDateOnly(doc.statementDate)],
      ["Patient MRN", doc.patient.mrn],
      ["Page", `${pageIndex + 1} of ${pages.length}`],
    ];
    details.forEach(([k, v], i) => {
      w.text(k, W - M - 150, 60 + i * 12, { color: MUTED, size: 8 });
      w.text(v, W - M, 60 + i * 12, { size: 8, right: true });
    });

    // ── Address block (window envelope) and the amount due ──
    w.text(patientName.toUpperCase(), M + 24, 132, { size: 10, bold: true });
    w.text(`${doc.patient.addressLine1}${doc.patient.addressLine2 ? `, ${doc.patient.addressLine2}` : ""}`.toUpperCase(), M + 24, 146, { size: 10 });
    w.text(`${doc.patient.city}, ${doc.patient.state} ${doc.patient.zip}`.toUpperCase(), M + 24, 160, { size: 10 });

    w.box(W - M - 200, 118, 200, 62, rgb(0.95, 0.97, 0.98));
    w.text("Amount due", W - M - 188, 128, { color: MUTED, size: 8 });
    w.text(formatCents(doc.balanceCents), W - M - 188, 142, { size: 18, bold: true });
    w.text(`Please pay by ${formatDateOnly(doc.dueDate)}`, W - M - 188, 166, { size: 8 });

    w.text(NOTICE_MESSAGE[Math.min(doc.noticeNumber, 3)], M, 204, { size: 9.5 });

    // ── Visits ──
    let top = 232;
    const cols = [
      { label: "Date of service", x: M, w: 72 },
      { label: "Visit", x: M + 72, w: 120 },
      { label: "Charges", x: M + 270, right: true },
      { label: "Insurance paid", x: M + 340, right: true },
      { label: "Ins. adjustments", x: M + 412, right: true },
      { label: "You paid", x: M + 466, right: true },
      { label: "You owe", x: W - M, right: true },
    ];
    w.line(top - 4, M, W - M, INK, 0.8);
    cols.forEach((c) => w.text(c.label, c.x, top, { size: 7.5, bold: true, right: c.right }));
    top += 14;
    w.line(top - 2);
    for (const v of visits) {
      w.text(formatDateOnly(v.serviceDate), M, top + 4, { size: 8.5 });
      w.text(v.department, M + 72, top + 4, { size: 8.5 });
      w.text(`Account ${v.accountNumber}${v.insurancePendingCents > 0 ? " · insurance still pending" : ""}`, M + 72, top + 15, { size: 7, color: MUTED });
      w.text(formatCents(v.chargesCents), M + 270, top + 4, { size: 8.5, right: true });
      w.text(formatCents(v.insurancePaidCents), M + 340, top + 4, { size: 8.5, right: true });
      w.text(formatCents(v.insuranceAdjustedCents), M + 412, top + 4, { size: 8.5, right: true });
      w.text(formatCents(v.patientPaidCents), M + 466, top + 4, { size: 8.5, right: true });
      w.text(formatCents(v.balanceCents), W - M, top + 4, { size: 8.5, bold: true, right: true });
      top += 28;
      w.line(top - 4);
    }
    if (pageIndex === pages.length - 1) {
      w.text("Total you owe", M + 412, top + 4, { size: 9, bold: true, right: true });
      w.text(formatCents(doc.balanceCents), W - M, top + 4, { size: 10, bold: true, right: true });
      if (doc.visits.some((v) => v.insurancePendingCents > 0)) {
        w.text("Where insurance is still pending, your amount may go down once your insurance pays.", M, top + 26, { size: 8, color: MUTED });
      }
    }

    // ── Help and financial assistance ──
    const helpTop = 548;
    w.text("Can't pay the full amount?", M, helpTop, { size: 9, bold: true });
    w.text(`Call ${f.phone} to set up an interest-free payment plan.`, M, helpTop + 13, { size: 8.5 });
    w.text("Financial assistance", M + 270, helpTop, { size: 9, bold: true });
    w.text("You may qualify for free or reduced-cost care under our", M + 270, helpTop + 13, { size: 8.5 });
    w.text("Financial Assistance Policy. Ask us for a plain-language summary.", M + 270, helpTop + 24, { size: 8.5 });

    // ── Tear-off payment stub ──
    const stub = 612;
    w.line(stub, M, W - M, MUTED, 0.6, true);
    w.text("Please detach and return this part with your payment", M, stub + 8, { size: 7, color: MUTED });
    w.text(f.name.toUpperCase(), M, stub + 30, { size: 9, bold: true });
    w.text("PATIENT BILLING OFFICE", M, stub + 43, { size: 9 });
    w.text(`${f.addressLine1}`.toUpperCase(), M, stub + 56, { size: 9 });
    w.text(`${f.city}, ${f.state} ${f.zip}`.toUpperCase(), M, stub + 69, { size: 9 });
    const stubRows: [string, string][] = [
      ["Statement no.", doc.statementNumber],
      ["Patient", patientName],
      ["MRN", doc.patient.mrn],
      ["Amount due", formatCents(doc.balanceCents)],
      ["Due by", formatDateOnly(doc.dueDate)],
    ];
    stubRows.forEach(([k, v], i) => {
      w.text(k, W - M - 220, stub + 30 + i * 13, { size: 8, color: MUTED });
      w.text(v, W - M - 130, stub + 30 + i * 13, { size: 8.5, bold: k === "Amount due" });
    });
    w.box(W - M - 220, stub + 100, 220, 26);
    w.text("Amount enclosed  $", W - M - 214, stub + 109, { size: 9 });
    w.text("Make checks payable to the hospital. Write the statement number on your check.", M, stub + 112, { size: 7, color: MUTED });

    w.text(`Demo statement with fictional data · generated ${formatDateTime(new Date())}`, M, H - 28, { size: 6.5, color: MUTED });
  });

  return pdf.save();
}
