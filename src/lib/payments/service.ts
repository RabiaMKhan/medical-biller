// Payment posting on the server (UC-12, UC-13): import an 835, match each claim,
// post the ledger, and keep the file exactly as received. Also runs the demo payer.
import "server-only";
import { createHash, randomInt } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { ClaimStatus, RemittanceSource } from "@/generated/prisma/enums";
import { auditUserAction } from "../audit";
import { hospitalToday } from "../dates";
import { db } from "../db";
import { stableHash } from "../eligibility";
import { formatCents } from "../money";
import type { CurrentUser } from "../session";
import { build835, readRemittance, type RemitClaim } from "../x12/835";
import { SUBMITTER_ID } from "../claims/service";
import { adjustmentCategory, CLAIM_STATUS_CODE_LABELS, POSTABLE_STATUS_CODES } from "./codes";
import { adjudicate, appealDecision, isHeldForReview, returnedControlNumber, reversalOf, type MockPayerClaim } from "./mock-payer";
import { planPosting, REMIT_POSTABLE_CLAIM_STATUSES } from "./posting";

/** Server actions accept 1 MB; leave room for the multipart overhead. */
export const MAX_835_BYTES = 900_000;

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };
type Tx = Prisma.TransactionClient;

export type ImportSummary = {
  remittanceId: string;
  claims: number;
  posted: number;
  unmatched: number;
  exceptions: number;
  paymentCents: number;
};

/** UC-12: check, store and auto-post one 835 file. */
export async function importRemittance(
  user: CurrentUser,
  file: { fileName: string; content: string; source: RemittanceSource },
): Promise<Outcome<ImportSummary>> {
  if (Buffer.byteLength(file.content) > MAX_835_BYTES) return { ok: false, error: "The file is too large (900 KB at most)." };
  const read = readRemittance(file.content);
  if (!read.ok) {
    const more = read.problems.length > 3 ? ` (and ${read.problems.length - 3} more)` : "";
    return { ok: false, error: `This 835 can't be imported: ${read.problems.slice(0, 3).join("; ")}${more}.` };
  }
  const remit = read.remittance;
  const payer = remit.payer.id ? await db.payer.findUnique({ where: { ediPayerId: remit.payer.id }, select: { id: true } }) : null;
  if (!payer) return { ok: false, error: `The payer in this file (ID ${remit.payer.id ?? "missing"}) isn't set up in this system.` };

  const contentSha256 = createHash("sha256").update(file.content).digest("hex");
  const duplicate = await db.remittance.findFirst({
    where: { OR: [{ contentSha256 }, { payerIdentifier: remit.payerIdentifier, traceNumber: remit.traceNumber }] },
    select: { id: true },
  });
  if (duplicate) return { ok: false, error: "This remittance was already imported (same file, or same check/EFT trace number)." };

  const summary = await db.$transaction(
    async (tx) => {
      const remittance = await tx.remittance.create({
        data: {
          fileName: file.fileName.slice(0, 120),
          content: file.content,
          contentSha256,
          source: file.source,
          payerId: payer.id,
          payerName: remit.payer.name,
          payerIdentifier: remit.payerIdentifier,
          traceNumber: remit.traceNumber,
          paymentMethod: remit.payment.method,
          paymentCents: remit.payment.amountCents,
          paymentDate: remit.payment.date,
          providerAdjustments: remit.providerAdjustments.length > 0 ? remit.providerAdjustments : undefined,
          importedById: user.id,
        },
        select: { id: true },
      });
      const counts = { POSTED: 0, UNMATCHED: 0, EXCEPTION: 0 };
      for (const [index, claim] of remit.claims.entries()) {
        const remittanceClaimId = await storeRemittanceClaim(tx, remittance.id, index + 1, claim);
        const result = await postRemittanceClaim(tx, user, remittanceClaimId, {
          payerId: payer.id,
          paymentDate: remit.payment.date,
          traceNumber: remit.traceNumber,
        });
        counts[result] += 1;
      }
      await auditUserAction(
        user,
        {
          action: "CREATE",
          entityType: "Remittance",
          entityId: remittance.id,
          details: { source: file.source, claims: remit.claims.length, posted: counts.POSTED, unmatched: counts.UNMATCHED, exceptions: counts.EXCEPTION, paymentCents: remit.payment.amountCents },
        },
        tx,
      );
      return { remittanceId: remittance.id, claims: remit.claims.length, posted: counts.POSTED, unmatched: counts.UNMATCHED, exceptions: counts.EXCEPTION, paymentCents: remit.payment.amountCents };
    },
    { timeout: 60_000 },
  );
  return { ok: true, value: summary };
}

/** Save one CLP loop with its lines and CAS adjustments, as received. Starts UNMATCHED. */
async function storeRemittanceClaim(tx: Tx, remittanceId: string, sequence: number, claim: RemitClaim): Promise<string> {
  const row = await tx.remittanceClaim.create({
    data: {
      remittanceId,
      sequence,
      patientControlNumber: claim.patientControlNumber,
      statusCode: claim.statusCode,
      chargeCents: claim.chargeCents,
      paidCents: claim.paidCents,
      patientResponsibilityCents: claim.patientResponsibilityCents,
      payerClaimControlNumber: claim.payerClaimControlNumber,
      patientName: claim.patient ? `${claim.patient.lastName}, ${claim.patient.firstName}`.slice(0, 120) : null,
      remarkCodes: claim.remarkCodes,
      postingStatus: "UNMATCHED",
    },
    select: { id: true },
  });
  const category = (a: { groupCode: string; reasonCode: string }) => adjustmentCategory(a.groupCode, a.reasonCode);
  if (claim.adjustments.length > 0) {
    await tx.remittanceAdjustment.createMany({ data: claim.adjustments.map((a) => ({ ...a, remittanceClaimId: row.id, category: category(a) })) });
  }
  for (const [index, line] of claim.lines.entries()) {
    const stored = await tx.remittanceServiceLine.create({
      data: {
        remittanceClaimId: row.id,
        sequence: index + 1,
        lineItemControl: line.lineItemControl,
        procedureCode: line.procedureCode,
        modifiers: line.modifiers,
        revenueCode: line.revenueCode && /^\d{4}$/.test(line.revenueCode) ? line.revenueCode : null,
        chargeCents: line.chargeCents,
        paidCents: line.paidCents,
        allowedCents: line.allowedCents,
        units: line.units !== null && Number.isSafeInteger(line.units) ? line.units : null,
        serviceDate: line.serviceDate,
        remarkCodes: line.remarkCodes,
      },
      select: { id: true },
    });
    if (line.adjustments.length > 0) {
      await tx.remittanceAdjustment.createMany({
        data: line.adjustments.map((a) => ({ ...a, remittanceClaimId: row.id, serviceLineId: stored.id, category: category(a) })),
      });
    }
  }
  return row.id;
}

type PostResult = "POSTED" | "UNMATCHED" | "EXCEPTION";

/**
 * UC-13: match one remittance claim to our claim and post it. A claim number that isn't
 * ours stays UNMATCHED for a person; anything unusual becomes an EXCEPTION, never a guess.
 */
async function postRemittanceClaim(
  tx: Tx,
  user: CurrentUser,
  remittanceClaimId: string,
  context: { payerId: string; paymentDate: Date; traceNumber: string },
  claimId?: string,
): Promise<PostResult> {
  const remit = await tx.remittanceClaim.findUniqueOrThrow({
    where: { id: remittanceClaimId },
    include: { adjustments: { select: { groupCode: true, reasonCode: true, amountCents: true, category: true } } },
  });
  const found = claimId
    ? await tx.claim.findUnique({ where: { id: claimId }, select: { id: true } })
    : await tx.claim.findFirst({ where: { claimNumber: remit.patientControlNumber, payerId: context.payerId }, select: { id: true } });
  if (!found) return "UNMATCHED";

  // Lock the claim row: two postings to one claim must not interleave.
  await tx.$queryRaw`SELECT 1 FROM "claim" WHERE "id" = ${found.id} FOR UPDATE`;
  const claim = await tx.claim.findUniqueOrThrow({
    where: { id: found.id },
    select: { id: true, claimNumber: true, status: true, payerId: true, encounterId: true, encounter: { select: { patientId: true } }, replacedBy: { select: { id: true } } },
  });

  const exception = async (reason: string): Promise<PostResult> => {
    await tx.remittanceClaim.update({ where: { id: remittanceClaimId }, data: { claimId: claim.id, postingStatus: "EXCEPTION", exceptionReason: reason } });
    return "EXCEPTION";
  };
  if (claim.payerId !== context.payerId) return exception("The claim belongs to a different payer.");
  if (!POSTABLE_STATUS_CODES.has(remit.statusCode)) {
    return exception(`Claim status ${remit.statusCode} (${CLAIM_STATUS_CODE_LABELS[remit.statusCode] ?? "unknown"}) can't be posted automatically.`);
  }
  if (!REMIT_POSTABLE_CLAIM_STATUSES.includes(claim.status)) return exception("The claim hasn't been submitted.");

  // Duplicate protection: each payment must be reversed before the claim is paid again.
  const history = await tx.remittanceClaim.groupBy({
    by: ["statusCode"],
    where: { claimId: claim.id, postingStatus: "POSTED" },
    _count: { _all: true },
  });
  const reversals = history.filter((h) => h.statusCode === "22").reduce((n, h) => n + h._count._all, 0);
  const decisions = history.filter((h) => h.statusCode !== "22").reduce((n, h) => n + h._count._all, 0);
  if (remit.statusCode === "22" && reversals >= decisions) return exception("The payer reversed a payment that isn't posted on this claim.");
  if (remit.statusCode !== "22" && decisions > reversals) return exception("Possible duplicate: this claim already has a payer decision posted that wasn't reversed.");

  const plan = planPosting({
    statusCode: remit.statusCode,
    paidCents: remit.paidCents,
    patientResponsibilityCents: remit.patientResponsibilityCents,
    adjustments: remit.adjustments,
    replaced: claim.replacedBy !== null,
  });
  if (plan.entries.length > 0) {
    await tx.ledgerEntry.createMany({
      data: plan.entries.map((entry) => ({ ...entry, encounterId: claim.encounterId, claimId: claim.id, remittanceClaimId, postedById: user.id })),
    });
  }
  await tx.claim.update({
    where: { id: claim.id },
    data: {
      status: plan.status,
      adjudicatedAt: context.paymentDate,
      ...(remit.statusCode !== "22" && remit.payerClaimControlNumber ? { payerClaimControlNumber: remit.payerClaimControlNumber } : {}),
    },
  });
  await tx.remittanceClaim.update({
    where: { id: remittanceClaimId },
    data: { claimId: claim.id, postingStatus: "POSTED", postedAt: new Date(), postedById: user.id },
  });

  const sumOf = (category: string) => remit.adjustments.filter((a) => a.category === category).reduce((s, a) => s + a.amountCents, 0);
  const denialCodes = [...new Set(remit.adjustments.filter((a) => a.category === "DENIAL").map((a) => `${a.groupCode}-${a.reasonCode}`))];
  const text =
    remit.statusCode === "22"
      ? `Payer reversed its earlier decision (835 trace ${context.traceNumber}): ${formatCents(-remit.paidCents)} payment taken back.`
      : `835 posted (trace ${context.traceNumber}): paid ${formatCents(remit.paidCents)}, contractual ${formatCents(sumOf("CONTRACTUAL"))}, ` +
        `patient ${formatCents(sumOf("PATIENT"))}` +
        (plan.deniedCents > 0 ? `, denied ${formatCents(plan.deniedCents)} (${denialCodes.join(", ")}).` : ".");
  await tx.claimNote.create({ data: { claimId: claim.id, kind: "PAYER", text, authorId: user.id } });
  await auditUserAction(
    user,
    {
      action: "UPDATE",
      entityType: "Claim",
      entityId: claim.id,
      patientId: claim.encounter.patientId,
      details: { posting: { remittanceClaimId, statusCode: remit.statusCode, paidCents: remit.paidCents, deniedCents: plan.deniedCents }, status: { from: claim.status, to: plan.status } },
    },
    tx,
  );
  return "POSTED";
}

/** A person matches an unmatched 835 claim to one of our claims, then it posts as usual. */
export async function matchRemittanceClaim(user: CurrentUser, remittanceClaimId: string, claimNumber: string): Promise<Outcome<PostResult>> {
  const remit = await db.remittanceClaim.findUnique({
    where: { id: remittanceClaimId },
    select: { postingStatus: true, remittance: { select: { payerId: true, paymentDate: true, traceNumber: true } } },
  });
  if (!remit) return { ok: false, error: "Remittance line not found." };
  if (remit.postingStatus !== "UNMATCHED") return { ok: false, error: "This line is already matched." };
  if (!remit.remittance.payerId) return { ok: false, error: "The remittance has no known payer." };
  const claim = await db.claim.findUnique({ where: { claimNumber }, select: { id: true, payerId: true } });
  if (!claim) return { ok: false, error: `No claim ${claimNumber}.` };
  if (claim.payerId !== remit.remittance.payerId) return { ok: false, error: "That claim was billed to a different payer." };

  const result = await db.$transaction(async (tx) => {
    const outcome = await postRemittanceClaim(
      tx,
      user,
      remittanceClaimId,
      { payerId: remit.remittance.payerId!, paymentDate: remit.remittance.paymentDate, traceNumber: remit.remittance.traceNumber },
      claim.id,
    );
    await auditUserAction(user, { action: "UPDATE", entityType: "RemittanceClaim", entityId: remittanceClaimId, details: { matchedClaimId: claim.id, result: outcome } }, tx);
    return outcome;
  });
  return { ok: true, value: result };
}

/** A person closes an 835 line that must not post (a duplicate, or not our claim), with the reason. */
export async function resolveRemittanceClaim(user: CurrentUser, remittanceClaimId: string, note: string): Promise<Outcome<null>> {
  const done = await db.$transaction(async (tx) => {
    const { count } = await tx.remittanceClaim.updateMany({
      where: { id: remittanceClaimId, postingStatus: { in: ["UNMATCHED", "EXCEPTION"] } },
      data: { postingStatus: "RESOLVED", resolutionNote: note, postedAt: new Date(), postedById: user.id },
    });
    if (count === 0) return false;
    await auditUserAction(user, { action: "UPDATE", entityType: "RemittanceClaim", entityId: remittanceClaimId, details: { postingStatus: "RESOLVED" } }, tx);
    return true;
  });
  return done ? { ok: true, value: null } : { ok: false, error: "This line was already posted or closed." };
}

// ── Demo payer ──────────────────────────────────────

const toRemitClaim = (row: Prisma.RemittanceClaimGetPayload<{ include: { lines: true; adjustments: true } }>): RemitClaim => ({
  patientControlNumber: row.patientControlNumber,
  statusCode: row.statusCode,
  chargeCents: row.chargeCents,
  paidCents: row.paidCents,
  patientResponsibilityCents: row.patientResponsibilityCents,
  filingIndicator: null,
  payerClaimControlNumber: row.payerClaimControlNumber,
  facilityCode: null,
  frequencyCode: null,
  patient: null,
  statementFrom: null,
  statementTo: null,
  adjustments: row.adjustments.filter((a) => a.serviceLineId === null),
  remarkCodes: row.remarkCodes,
  lines: [...row.lines]
    .sort((a, b) => a.sequence - b.sequence)
    .map((line) => ({
      procedureCode: line.procedureCode,
      modifiers: line.modifiers,
      revenueCode: line.revenueCode,
      chargeCents: line.chargeCents,
      paidCents: line.paidCents,
      units: line.units,
      serviceDate: line.serviceDate,
      lineItemControl: line.lineItemControl,
      allowedCents: line.allowedCents,
      adjustments: row.adjustments.filter((a) => a.serviceLineId === line.id),
      remarkCodes: line.remarkCodes,
    })),
});

/** The payer decision currently in force on a claim (the latest one not reversed), if any. */
async function decisionInForce(claimId: string) {
  const posted = await db.remittanceClaim.findMany({
    where: { claimId, postingStatus: "POSTED" },
    orderBy: [{ remittance: { importedAt: "asc" } }, { sequence: "asc" }],
    include: { lines: true, adjustments: true },
  });
  const decisions = posted.filter((r) => r.statusCode !== "22");
  const reversals = posted.length - decisions.length;
  return { current: decisions.length > reversals ? decisions[decisions.length - 1] : null, count: decisions.length };
}

export type MockPayerSummary = { accepted: number; held: number; files: number; posted: number; unmatched: number; appealsUpheld: number };

/**
 * Demo only: the payer acknowledges new claims (277CA) and sends one 835 per payer for
 * claims it has processed. Same import and posting path as an uploaded file.
 */
export async function runMockPayer(user: CurrentUser): Promise<Outcome<MockPayerSummary>> {
  const waiting: ClaimStatus[] = ["SUBMITTED", "ACCEPTED", "APPEALED"];
  const claims = await db.claim.findMany({
    where: { status: { in: waiting } },
    orderBy: { submittedAt: "asc" },
    take: 300,
    include: {
      lines: { orderBy: { lineNumber: "asc" } },
      payer: true,
      coverage: true,
      encounter: { select: { type: true, patientId: true, patient: { select: { firstName: true, lastName: true } } } },
      replaces: { select: { id: true, claimNumber: true } },
    },
  });
  if (claims.length === 0) return { ok: false, error: "No claims are waiting for a payer response. Submit some claims first." };

  const paymentDate = hospitalToday();
  const now = new Date();
  const summary: MockPayerSummary = { accepted: 0, held: 0, files: 0, posted: 0, unmatched: 0, appealsUpheld: 0 };
  const byPayer = new Map<string, { payer: (typeof claims)[number]["payer"]; remits: RemitClaim[] }>();
  const add = (payer: (typeof claims)[number]["payer"], remit: RemitClaim) => {
    const group = byPayer.get(payer.id) ?? { payer, remits: [] };
    group.remits.push(remit);
    byPayer.set(payer.id, group);
  };

  for (const claim of claims) {
    // 277CA: the payer acknowledges a newly submitted claim.
    if (claim.status === "SUBMITTED") {
      await db.$transaction(async (tx) => {
        const { count } = await tx.claim.updateMany({ where: { id: claim.id, status: "SUBMITTED" }, data: { status: "ACCEPTED", acceptedAt: now } });
        if (count === 0) return;
        await tx.claimNote.create({ data: { claimId: claim.id, kind: "PAYER", text: "Accepted by the payer (277CA acknowledgement).", authorId: user.id } });
        await auditUserAction(user, { action: "UPDATE", entityType: "Claim", entityId: claim.id, patientId: claim.encounter.patientId, details: { status: { from: "SUBMITTED", to: "ACCEPTED" }, source: "MOCK_PAYER" } }, tx);
      });
      summary.accepted += 1;
      if (isHeldForReview(claim.claimNumber)) {
        summary.held += 1;
        continue;
      }
    }

    const { current, count } = await decisionInForce(claim.id);
    const input: MockPayerClaim = {
      claimNumber: claim.claimNumber,
      type: claim.type,
      frequencyCode: claim.frequencyCode,
      encounterType: claim.encounter.type,
      billTypeCode: claim.billTypeCode,
      placeOfServiceCode: claim.placeOfServiceCode,
      statementFrom: claim.statementFrom,
      statementTo: claim.statementTo,
      payer: { type: claim.payer.type, ediPayerId: claim.payer.ediPayerId },
      coverage: claim.coverage,
      patient: claim.encounter.patient,
      lines: claim.lines,
      adjudicationCount: count,
    };

    if (claim.status === "APPEALED") {
      if (!current) continue;
      const denied = [...new Set(current.adjustments.filter((a) => a.category === "DENIAL").map((a) => a.reasonCode))];
      const decision = appealDecision(claim.claimNumber, denied);
      if (decision.overturned.length === 0) {
        await db.$transaction(async (tx) => {
          const { count: changed } = await tx.claim.updateMany({ where: { id: claim.id, status: "APPEALED" }, data: { status: "DENIED" } });
          if (changed === 0) return;
          await tx.claimNote.create({ data: { claimId: claim.id, kind: "PAYER", text: decision.message, authorId: user.id } });
          await auditUserAction(user, { action: "UPDATE", entityType: "Claim", entityId: claim.id, patientId: claim.encounter.patientId, details: { status: { from: "APPEALED", to: "DENIED" }, source: "MOCK_PAYER" } }, tx);
        });
        summary.appealsUpheld += 1;
        continue;
      }
      add(claim.payer, reversalOf(toRemitClaim(current), claim.claimNumber));
      add(claim.payer, adjudicate(input, { paymentDate, allowRandomDenials: claim.frequencyCode === "1", overturned: decision.overturned }));
      continue;
    }

    if (claim.replaces) {
      // A corrected claim: the payer takes back the original decision, then decides the new claim.
      const original = await decisionInForce(claim.replaces.id);
      if (original.current) add(claim.payer, reversalOf(toRemitClaim(original.current), claim.replaces.claimNumber));
      add(claim.payer, adjudicate(input, { paymentDate, allowRandomDenials: false }));
      continue;
    }
    if (current) continue; // already decided; nothing new to say
    // Already sent but the hospital hasn't matched it yet: the payer doesn't send it again.
    const sentUnmatched = await db.remittanceClaim.count({
      where: {
        postingStatus: "UNMATCHED",
        patientControlNumber: { in: [claim.claimNumber, returnedControlNumber(claim.claimNumber, true)] },
        remittance: { payerId: claim.payerId },
      },
    });
    if (sentUnmatched > 0) continue;
    add(claim.payer, adjudicate(input, { paymentDate, allowRandomDenials: true }));
  }

  const facility = await db.facility.findFirstOrThrow({ select: { name: true, npi: true, taxId: true } });
  for (const { payer, remits } of byPayer.values()) {
    const control = randomInt(100_000_000, 999_999_999);
    const content = build835({
      interchangeControlNumber: control,
      createdAt: now,
      payer: { name: payer.name, ediPayerId: payer.ediPayerId, address: { line1: payer.addressLine1, line2: null, city: payer.city, state: payer.state, zip: payer.zip } },
      payee: facility,
      receiverId: SUBMITTER_ID,
      traceNumber: `${remits.some((r) => r.paidCents > 0) ? "CHK" : "EOB"}${randomInt(10_000_000, 99_999_999)}`,
      payerIdentifier: `1${String(stableHash(payer.ediPayerId) % 1_000_000_000).padStart(9, "0")}`,
      paymentDate,
      claims: remits,
    });
    const imported = await importRemittance(user, { fileName: `835_${payer.ediPayerId}_${control}.x12`, content, source: "MOCK_PAYER" });
    if (!imported.ok) return { ok: false, error: `The demo payer's 835 failed to import: ${imported.error}` };
    summary.files += 1;
    summary.posted += imported.value.posted;
    summary.unmatched += imported.value.unmatched;
  }
  return { ok: true, value: summary };
}
