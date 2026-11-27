// Denial follow-up on the server (UC-14, UC-15): appeal, corrected (replacement) claims,
// write-offs with manager approval, and follow-up notes. Every change is audited in the
// same transaction, and money changes lock the claim row first.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { auditUserAction } from "../audit";
import { scrubAndSave } from "../claims/service";
import { db } from "../db";
import { formatCents } from "../money";
import { can } from "../permissions";
import type { CurrentUser } from "../session";
import { isOpenDenial, WRITE_OFF_REASONS, writeOffLimit, type WriteOffReason } from "../payments/codes";

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };
type Tx = Prisma.TransactionClient;

class Refused extends Error {}

/** Run a change in a transaction; a Refused error becomes a friendly message, anything else is a bug. */
async function attempt<T>(work: (tx: Tx) => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await db.$transaction(work) };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    throw error;
  }
}

async function lockClaim(tx: Tx, claimId: string) {
  await tx.$queryRaw`SELECT 1 FROM "claim" WHERE "id" = ${claimId} FOR UPDATE`;
  const claim = await tx.claim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      claimNumber: true,
      status: true,
      frequencyCode: true,
      encounterId: true,
      payerClaimControlNumber: true,
      replacesClaimId: true,
      encounter: { select: { patientId: true } },
      replacedBy: { select: { id: true, claimNumber: true } },
    },
  });
  if (!claim) throw new Refused("Claim not found.");
  return claim;
}

/** What the payer still owes on the claim: the INSURANCE ledger rows of this claim. */
export async function insuranceBalance(tx: Tx, claimId: string): Promise<number> {
  const { _sum } = await tx.ledgerEntry.aggregate({ where: { claimId, bucket: "INSURANCE" }, _sum: { amountCents: true } });
  return _sum.amountCents ?? 0;
}

const note = (tx: Tx, claimId: string, kind: "NOTE" | "APPEAL" | "SYSTEM", text: string, authorId: string) =>
  tx.claimNote.create({ data: { claimId, kind, text, authorId } });

/** A follow-up note (phone call with the payer, what was decided). */
export function addClaimNote(user: CurrentUser, claimId: string, text: string) {
  return attempt(async (tx) => {
    const claim = await lockClaim(tx, claimId);
    await note(tx, claim.id, "NOTE", text, user.id);
    await auditUserAction(user, { action: "UPDATE", entityType: "Claim", entityId: claim.id, patientId: claim.encounter.patientId, details: { noteAdded: true } }, tx);
    return null;
  });
}

/** UC-14: appeal a denial. The claim waits for the payer's answer. */
export function appealClaim(user: CurrentUser, claimId: string, reason: string) {
  return attempt(async (tx) => {
    const claim = await lockClaim(tx, claimId);
    if (!isOpenDenial(claim.status)) throw new Refused("Only denied or partly paid claims can be appealed.");
    await tx.claim.update({ where: { id: claim.id }, data: { status: "APPEALED" } });
    await note(tx, claim.id, "APPEAL", reason, user.id);
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Claim", entityId: claim.id, patientId: claim.encounter.patientId, details: { status: { from: claim.status, to: "APPEALED" } } },
      tx,
    );
    return null;
  });
}

/**
 * UC-14: start a corrected claim (frequency 7). It copies the original; the biller fixes it,
 * scrubs and submits it. Submitting it closes the original and moves its charges.
 */
export async function createReplacementClaim(user: CurrentUser, claimId: string): Promise<Outcome<string>> {
  const created = await attempt(async (tx) => {
    const original = await lockClaim(tx, claimId);
    if (original.replacedBy) throw new Refused(`Replacement claim ${original.replacedBy.claimNumber} already exists.`);
    if (!["PAID", "PARTIALLY_PAID", "DENIED"].includes(original.status)) {
      throw new Refused("Only claims the payer has decided (paid, partly paid or denied) can be corrected.");
    }
    if (!original.payerClaimControlNumber) throw new Refused("The payer hasn't given this claim its own number yet.");

    const source = await tx.claim.findUniqueOrThrow({ where: { id: claimId }, include: { lines: { orderBy: { lineNumber: "asc" } } } });
    const replacement = await tx.claim.create({
      data: {
        encounterId: source.encounterId,
        coverageId: source.coverageId,
        payerId: source.payerId,
        type: source.type,
        frequencyCode: "7",
        replacesClaimId: source.id,
        billTypeCode: source.billTypeCode ? `${source.billTypeCode.slice(0, 3)}7` : null, // 0137: replacement of prior claim
        placeOfServiceCode: source.placeOfServiceCode,
        attendingProviderId: source.attendingProviderId,
        renderingProviderId: source.renderingProviderId,
        statementFrom: source.statementFrom,
        statementTo: source.statementTo,
        totalChargeCents: source.totalChargeCents,
        diagnosisCodes: source.diagnosisCodes,
        priorAuthNumber: source.priorAuthNumber,
        createdById: user.id,
        lines: {
          create: source.lines.map((line) => ({
            lineNumber: line.lineNumber,
            chargeId: line.chargeId,
            revenueCode: line.revenueCode,
            procedureCode: line.procedureCode,
            modifiers: line.modifiers,
            serviceDate: line.serviceDate,
            units: line.units,
            chargeCents: line.chargeCents,
            diagnosisPointers: line.diagnosisPointers,
          })),
        },
      },
      select: { id: true, claimNumber: true },
    });
    await note(tx, original.id, "SYSTEM", `Replacement claim ${replacement.claimNumber} started.`, user.id);
    await auditUserAction(
      user,
      { action: "CREATE", entityType: "Claim", entityId: replacement.id, patientId: original.encounter.patientId, details: { replaces: original.id, frequencyCode: "7" } },
      tx,
    );
    return replacement.id;
  });
  if (created.ok) await scrubAndSave(user, created.value);
  return created;
}

/** Drop a replacement claim that was never sent. */
export function discardReplacement(user: CurrentUser, claimId: string) {
  return attempt(async (tx) => {
    const claim = await lockClaim(tx, claimId);
    if (claim.frequencyCode !== "7" || !claim.replacesClaimId) throw new Refused("Only replacement claims can be discarded.");
    if (claim.status !== "DRAFT" && claim.status !== "SCRUBBED") throw new Refused("This replacement was already submitted.");
    await tx.claim.delete({ where: { id: claim.id } });
    await note(tx, claim.replacesClaimId, "SYSTEM", `Replacement claim ${claim.claimNumber} discarded before sending.`, user.id);
    await auditUserAction(user, { action: "UPDATE", entityType: "Claim", entityId: claim.id, patientId: claim.encounter.patientId, details: { discarded: true } }, tx);
    return claim.replacesClaimId;
  });
}

/**
 * Correct one line of a replacement claim: the modifiers (CARC 4) or the HCPCS code
 * (CARC 16 / M51, e.g. 99213 → G0463 for a Medicare clinic visit). Original claims are
 * fixed in coding before they are sent; after that only a replacement can change.
 */
export async function setLineCodes(
  user: CurrentUser,
  claimId: string,
  lineNumber: number,
  codes: { procedureCode: string | null; modifiers: string[] },
): Promise<Outcome<null>> {
  const changed = await attempt(async (tx) => {
    const claim = await lockClaim(tx, claimId);
    if (claim.frequencyCode !== "7") throw new Refused("Codes on an original claim are fixed in coding. Correct a sent claim with a replacement claim.");
    if (claim.status !== "DRAFT" && claim.status !== "SCRUBBED") throw new Refused("This claim was already submitted.");
    const line = await tx.claimLine.findUnique({ where: { claimId_lineNumber: { claimId, lineNumber } }, select: { procedureCode: true, modifiers: true } });
    if (!line) throw new Refused("Line not found.");
    if (codes.procedureCode) {
      const known = await tx.procedureCode.findFirst({ where: { code: codes.procedureCode, active: true }, select: { id: true } });
      if (!known) throw new Refused(`${codes.procedureCode} isn't an active CPT/HCPCS code in this system.`);
    } else if (line.procedureCode) {
      throw new Refused("Enter a CPT/HCPCS code.");
    }
    await tx.claimLine.update({ where: { claimId_lineNumber: { claimId, lineNumber } }, data: { procedureCode: codes.procedureCode, modifiers: codes.modifiers } });
    await tx.claim.update({ where: { id: claimId }, data: { status: "DRAFT" } });
    const changedFields = [
      ...(line.procedureCode !== codes.procedureCode ? ["procedureCode"] : []),
      ...(line.modifiers.join() !== codes.modifiers.join() ? ["modifiers"] : []),
    ];
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Claim", entityId: claimId, patientId: claim.encounter.patientId, details: { lineNumber, changedFields, from: { procedureCode: line.procedureCode, modifiers: line.modifiers } } },
      tx,
    );
    return null;
  });
  if (changed.ok) await scrubAndSave(user, claimId);
  return changed;
}

/** Post a write-off and close the claim when nothing is left. */
async function postWriteOff(
  tx: Tx,
  user: CurrentUser,
  claim: Awaited<ReturnType<typeof lockClaim>>,
  request: { id: string; amountCents: number; reasonCode: string },
) {
  await tx.ledgerEntry.create({
    data: {
      encounterId: claim.encounterId,
      claimId: claim.id,
      bucket: "INSURANCE",
      type: "WRITE_OFF",
      amountCents: -request.amountCents,
      reasonCode: request.reasonCode,
      description: `Write-off: ${WRITE_OFF_REASONS[request.reasonCode as WriteOffReason] ?? request.reasonCode}`,
      adjustmentRequestId: request.id,
      postedById: user.id,
    },
  });
  if ((await insuranceBalance(tx, claim.id)) === 0) {
    await tx.claim.update({ where: { id: claim.id }, data: { status: "CLOSED" } });
    await note(tx, claim.id, "SYSTEM", "Insurance balance is zero: claim closed.", user.id);
  }
}

/**
 * UC-15: write off part of an open denial. Within the user's limit it posts now; above it,
 * it waits for a Revenue Cycle Manager who isn't the requester.
 */
export function requestWriteOff(user: CurrentUser, input: { claimId: string; amountCents: number; reasonCode: WriteOffReason; note: string }) {
  return attempt(async (tx) => {
    const claim = await lockClaim(tx, input.claimId);
    if (!isOpenDenial(claim.status)) throw new Refused("Only denied or partly paid claims can be written off.");
    const balance = await insuranceBalance(tx, claim.id);
    const { _sum } = await tx.adjustmentRequest.aggregate({ where: { claimId: claim.id, status: "PENDING" }, _sum: { amountCents: true } });
    const available = balance - (_sum.amountCents ?? 0);
    if (input.amountCents > available) throw new Refused(`Only ${formatCents(Math.max(0, available))} is open on this claim (after pending write-offs).`);

    // The limit counts everything this person has written off on this claim without a manager,
    // so 20 requests of $250 can't add up to a $5,000 write-off nobody approved.
    const { _sum: alreadyWithoutManager } = await tx.adjustmentRequest.aggregate({
      where: { claimId: claim.id, requestedById: user.id, status: "APPROVED", decidedById: null },
      _sum: { amountCents: true },
    });
    const withinLimit = (alreadyWithoutManager.amountCents ?? 0) + input.amountCents <= writeOffLimit(user.role);
    const request = await tx.adjustmentRequest.create({
      data: {
        encounterId: claim.encounterId,
        claimId: claim.id,
        amountCents: input.amountCents,
        reasonCode: input.reasonCode,
        note: input.note,
        status: withinLimit ? "APPROVED" : "PENDING",
        requestedById: user.id,
        decidedAt: withinLimit ? new Date() : null,
      },
      select: { id: true, amountCents: true, reasonCode: true },
    });
    const label = `${formatCents(input.amountCents)} (${WRITE_OFF_REASONS[input.reasonCode]})`;
    await note(tx, claim.id, "SYSTEM", withinLimit ? `Wrote off ${label}: ${input.note}` : `Write-off of ${label} sent for manager approval: ${input.note}`, user.id);
    if (withinLimit) await postWriteOff(tx, user, claim, request);
    await auditUserAction(
      user,
      {
        action: "CREATE",
        entityType: "AdjustmentRequest",
        entityId: request.id,
        patientId: claim.encounter.patientId,
        details: { claimId: claim.id, amountCents: input.amountCents, reasonCode: input.reasonCode, status: withinLimit ? "APPROVED" : "PENDING" },
      },
      tx,
    );
    return withinLimit ? ("APPROVED" as const) : ("PENDING" as const);
  });
}

/** UC-15: a manager approves or rejects a write-off above the requester's limit. */
export function decideWriteOff(user: CurrentUser, requestId: string, approve: boolean, decisionNote: string) {
  return attempt(async (tx) => {
    if (!can(user.role, { adjustment: ["approve"] })) throw new Refused("Only a Revenue Cycle Manager can approve write-offs.");
    const request = await tx.adjustmentRequest.findUnique({ where: { id: requestId }, select: { id: true, claimId: true, amountCents: true, reasonCode: true, status: true, requestedById: true } });
    if (!request || request.status !== "PENDING") throw new Refused("This request was already decided.");
    if (request.requestedById === user.id) throw new Refused("You can't decide your own write-off request.");
    if (approve && request.amountCents > writeOffLimit(user.role)) throw new Refused("This amount is above your own approval limit.");

    const claim = await lockClaim(tx, request.claimId);
    if (approve) {
      if (!isOpenDenial(claim.status)) throw new Refused("The claim is no longer open (it was corrected, appealed or closed). Reject this request.");
      if ((await insuranceBalance(tx, claim.id)) < request.amountCents) throw new Refused("The open balance is now smaller than this write-off. Reject it and ask for a new one.");
    }
    const { count } = await tx.adjustmentRequest.updateMany({
      where: { id: request.id, status: "PENDING" },
      data: { status: approve ? "APPROVED" : "REJECTED", decidedById: user.id, decidedAt: new Date(), decisionNote: decisionNote || null },
    });
    if (count === 0) throw new Refused("This request was already decided.");
    await note(
      tx,
      claim.id,
      "SYSTEM",
      `Write-off of ${formatCents(request.amountCents)} ${approve ? "approved" : "rejected"} by ${user.name}${decisionNote ? `: ${decisionNote}` : "."}`,
      user.id,
    );
    if (approve) await postWriteOff(tx, user, claim, request);
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "AdjustmentRequest", entityId: request.id, patientId: claim.encounter.patientId, details: { status: approve ? "APPROVED" : "REJECTED" } },
      tx,
    );
    return null;
  });
}
