// Claim workflow on the server: build → scrub → submit, and back to coding.
// Called by the server actions; every change is audited in the same transaction.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { auditUserAction } from "../audit";
import { hospitalToday } from "../dates";
import { db } from "../db";
import type { CurrentUser } from "../session";
import { build837, checkEnvelope } from "../x12/837";
import { buildClaimDrafts } from "./build";
import type { ClaimDocument } from "./document";
import { hasErrors, scrubClaim, type ScrubInput } from "./scrubber";

/** Demo clearinghouse identifiers used in ISA06/ISA08 and the 1000A/1000B loops. */
export const SUBMITTER_ID = "MAPLERIDGE01";
export const CLEARINGHOUSE = { id: "DEMOCLRHOUSE", name: "Demo Clearinghouse" };

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

/** The primary coverage in force on the date of service (dates decide, not the "active" flag). */
export function findPrimaryCoverage(patientId: string, serviceDate: Date) {
  return db.coverage.findFirst({
    where: {
      patientId,
      priority: "PRIMARY",
      effectiveFrom: { lte: serviceDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: serviceDate } }],
    },
    orderBy: { effectiveFrom: "desc" },
    select: { id: true, payerId: true },
  });
}

/** UC-09: one 837I for the hospital lines and one 837P per doctor. The encounter becomes BILLED. */
export async function buildClaimsForEncounter(user: CurrentUser, encounterId: string): Promise<Outcome<string[]>> {
  const encounter = await db.encounter.findUnique({
    where: { id: encounterId },
    select: {
      status: true,
      type: true,
      patientId: true,
      arrivedAt: true,
      dischargedAt: true,
      attendingProviderId: true,
      diagnoses: { orderBy: { sequence: "asc" }, select: { diagnosisCode: { select: { code: true } } } },
      charges: {
        select: {
          id: true,
          chargeType: true,
          revenueCode: true,
          procedureCode: true,
          modifiers: true,
          serviceDate: true,
          quantity: true,
          totalCents: true,
          reversesChargeId: true,
          renderingProviderId: true,
        },
      },
    },
  });
  if (!encounter) return { ok: false, error: "Encounter not found." };
  if (encounter.status !== "CODED") return { ok: false, error: "Only coded encounters can be billed." };

  const serviceWindow = { from: hospitalToday(encounter.arrivedAt), to: hospitalToday(encounter.dischargedAt ?? encounter.arrivedAt) };
  const coverage = await findPrimaryCoverage(encounter.patientId, serviceWindow.from);
  if (!coverage) {
    return { ok: false, error: "No primary insurance on the date of service. This visit is self-pay and goes on a patient statement." };
  }

  const drafts = buildClaimDrafts({
    encounterType: encounter.type,
    serviceWindow,
    diagnosisCodes: encounter.diagnoses.map((d) => d.diagnosisCode.code),
    charges: encounter.charges,
  });
  if (drafts.length === 0) return { ok: false, error: "There are no billable charges on this encounter." };

  const claimIds = await db.$transaction(async (tx) => {
    // Optimistic lock: only one person can turn this encounter into claims.
    const { count } = await tx.encounter.updateMany({ where: { id: encounterId, status: "CODED" }, data: { status: "BILLED" } });
    if (count === 0) return null;
    const ids: string[] = [];
    for (const draft of drafts) {
      const claim = await tx.claim.create({
        data: {
          encounterId,
          coverageId: coverage.id,
          payerId: coverage.payerId,
          type: draft.type,
          billTypeCode: draft.billTypeCode,
          placeOfServiceCode: draft.placeOfServiceCode,
          attendingProviderId: encounter.attendingProviderId,
          renderingProviderId: draft.renderingProviderId,
          statementFrom: draft.statementFrom,
          statementTo: draft.statementTo,
          totalChargeCents: draft.totalChargeCents,
          diagnosisCodes: draft.diagnosisCodes,
          createdById: user.id,
          lines: { create: draft.lines },
        },
        select: { id: true },
      });
      await auditUserAction(
        user,
        { action: "CREATE", entityType: "Claim", entityId: claim.id, patientId: encounter.patientId, details: { encounterId, type: draft.type } },
        tx,
      );
      ids.push(claim.id);
    }
    return ids;
  });
  if (!claimIds) return { ok: false, error: "This encounter was changed by someone else. Reload the page." };

  // Billing offices scrub as soon as a claim is built.
  for (const id of claimIds) await scrubAndSave(user, id);
  return { ok: true, value: claimIds };
}

/** Everything the scrubber needs, read fresh: a fixed address or coverage shows up on re-scrub. */
async function loadScrubInput(claimId: string): Promise<ScrubInput | null> {
  const claim = await db.claim.findUnique({
    where: { id: claimId },
    include: {
      lines: { orderBy: { lineNumber: "asc" } },
      coverage: { select: { memberId: true, effectiveFrom: true, effectiveTo: true } },
      payer: { select: { type: true, requiresPriorAuth: true, timelyFilingDays: true } },
      attendingProvider: { select: { npi: true } },
      renderingProvider: { select: { npi: true } },
      replaces: { select: { payerClaimControlNumber: true } },
      encounter: {
        select: {
          admissionTypeCode: true,
          facility: { select: { npi: true } },
          patient: {
            select: { firstName: true, lastName: true, dateOfBirth: true, sex: true, addressLine1: true, city: true, state: true, zip: true },
          },
        },
      },
    },
  });
  if (!claim) return null;
  return {
    today: hospitalToday(),
    claim: {
      type: claim.type,
      totalChargeCents: claim.totalChargeCents,
      diagnosisCodes: claim.diagnosisCodes,
      statementFrom: claim.statementFrom,
      statementTo: claim.statementTo,
      priorAuthNumber: claim.priorAuthNumber,
      lines: claim.lines,
      frequencyCode: claim.frequencyCode,
      originalReference: claim.replaces?.payerClaimControlNumber ?? null,
    },
    admissionTypeCode: claim.encounter.admissionTypeCode,
    patient: claim.encounter.patient,
    coverage: claim.coverage,
    payer: claim.payer,
    billingNpi: claim.encounter.facility.npi,
    attendingNpi: claim.attendingProvider.npi,
    renderingNpi: claim.renderingProvider?.npi ?? null,
  };
}

/** UC-10: run the scrubber. No errors → SCRUBBED (ready to submit); errors → stays DRAFT. */
export async function scrubAndSave(user: CurrentUser, claimId: string): Promise<Outcome<{ errors: number; warnings: number }>> {
  const input = await loadScrubInput(claimId);
  if (!input) return { ok: false, error: "Claim not found." };
  const findings = scrubClaim(input);
  const errors = findings.filter((f) => f.severity === "ERROR").length;

  const saved = await db.$transaction(async (tx) => {
    const { count } = await tx.claim.updateMany({
      where: { id: claimId, status: { in: ["DRAFT", "SCRUBBED"] } },
      data: { status: hasErrors(findings) ? "DRAFT" : "SCRUBBED", scrubbedAt: new Date() },
    });
    if (count === 0) return false;
    await tx.claimEdit.deleteMany({ where: { claimId } });
    await tx.claimEdit.createMany({ data: findings.map((f) => ({ ...f, claimId })) });
    const claim = await tx.claim.findUniqueOrThrow({ where: { id: claimId }, select: { encounter: { select: { patientId: true } } } });
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Claim", entityId: claimId, patientId: claim.encounter.patientId, details: { scrub: { errors, warnings: findings.length - errors } } },
      tx,
    );
    return true;
  });
  if (!saved) return { ok: false, error: "Only claims that haven't been submitted can be scrubbed." };
  return { ok: true, value: { errors, warnings: findings.length - errors } };
}

/** The claim as it will be printed or transmitted. */
export async function loadClaimDocument(claimId: string): Promise<ClaimDocument | null> {
  const claim = await db.claim.findUnique({
    where: { id: claimId },
    include: {
      lines: {
        orderBy: { lineNumber: "asc" },
        include: { charge: { select: { chargeMasterItem: { select: { description: true } } } } },
      },
      payer: true,
      coverage: true,
      attendingProvider: true,
      renderingProvider: true,
      encounter: { include: { facility: true, patient: true } },
      replaces: { select: { payerClaimControlNumber: true } },
    },
  });
  if (!claim) return null;
  const { encounter, coverage, payer } = claim;
  const { patient, facility } = encounter;
  const address = (a: { addressLine1: string; addressLine2?: string | null; city: string; state: string; zip: string }) => ({
    line1: a.addressLine1,
    line2: a.addressLine2 ?? null,
    city: a.city,
    state: a.state,
    zip: a.zip,
  });

  return {
    claimNumber: claim.claimNumber,
    type: claim.type,
    encounterType: encounter.type,
    accountNumber: encounter.accountNumber,
    frequencyCode: claim.frequencyCode,
    originalReference: claim.replaces?.payerClaimControlNumber ?? null,
    billTypeCode: claim.billTypeCode,
    placeOfServiceCode: claim.placeOfServiceCode,
    statementFrom: claim.statementFrom,
    statementTo: claim.statementTo,
    arrivedAt: encounter.arrivedAt,
    admissionTypeCode: encounter.admissionTypeCode,
    pointOfOriginCode: encounter.pointOfOriginCode,
    dischargeStatusCode: encounter.dischargeStatusCode,
    totalChargeCents: claim.totalChargeCents,
    diagnosisCodes: claim.diagnosisCodes,
    priorAuthNumber: claim.priorAuthNumber,
    facility: {
      name: facility.name,
      npi: facility.npi,
      taxId: facility.taxId,
      taxonomyCode: facility.taxonomyCode,
      phone: facility.phone,
      address: { line1: facility.addressLine1, line2: null, city: facility.city, state: facility.state, zip: facility.zip },
    },
    patient: {
      mrn: patient.mrn,
      firstName: patient.firstName,
      middleName: patient.middleName,
      lastName: patient.lastName,
      dateOfBirth: patient.dateOfBirth,
      sex: patient.sex,
      address: address(patient),
    },
    subscriber: {
      relationship: coverage.subscriberRelationship,
      firstName: coverage.subscriberFirstName,
      lastName: coverage.subscriberLastName,
      dateOfBirth: coverage.subscriberDateOfBirth,
      memberId: coverage.memberId,
      groupNumber: coverage.groupNumber,
      planName: coverage.planName,
    },
    payer: { name: payer.name, ediPayerId: payer.ediPayerId, type: payer.type, address: address(payer) },
    attending: {
      firstName: claim.attendingProvider.firstName,
      lastName: claim.attendingProvider.lastName,
      credential: claim.attendingProvider.credential,
      npi: claim.attendingProvider.npi,
    },
    rendering: claim.renderingProvider
      ? {
          firstName: claim.renderingProvider.firstName,
          lastName: claim.renderingProvider.lastName,
          credential: claim.renderingProvider.credential,
          npi: claim.renderingProvider.npi,
          taxonomyCode: claim.renderingProvider.taxonomyCode,
        }
      : null,
    lines: claim.lines.map((line) => ({
      lineNumber: line.lineNumber,
      revenueCode: line.revenueCode,
      description: line.charge?.chargeMasterItem.description ?? "",
      procedureCode: line.procedureCode,
      modifiers: line.modifiers,
      serviceDate: line.serviceDate,
      units: line.units,
      chargeCents: line.chargeCents,
      diagnosisPointers: line.diagnosisPointers,
    })),
  };
}

/**
 * UC-11: put scrubbed claims into X12 837 files (one per claim type), save each file
 * exactly as sent, and mark the claims SUBMITTED.
 */
export async function submitClaims(user: CurrentUser, claimIds: string[]): Promise<Outcome<{ files: number; claims: number }>> {
  const claims = await db.claim.findMany({
    where: { id: { in: claimIds } },
    select: {
      id: true,
      type: true,
      status: true,
      claimNumber: true,
      encounterId: true,
      totalChargeCents: true,
      replacesClaimId: true,
      encounter: { select: { patientId: true } },
    },
  });
  if (claims.length !== claimIds.length) return { ok: false, error: "Some claims weren't found." };
  if (claims.some((c) => c.status !== "SCRUBBED")) return { ok: false, error: "Only scrubbed claims with no errors can be submitted. Scrub them again first." };

  let files = 0;
  for (const [type, group] of Map.groupBy(claims, (c) => c.type)) {
    const documents = (await Promise.all(group.map((c) => loadClaimDocument(c.id)))).filter((d): d is ClaimDocument => d !== null);
    const done = await db.$transaction(async (tx) => {
      // ISA13 comes from a sequence, so it is unique even if two billers submit at once.
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('x12_interchange_seq')`;
      const interchangeControlNumber = Number(nextval);
      const createdAt = new Date();
      const content = build837({
        type,
        interchangeControlNumber,
        createdAt,
        senderId: SUBMITTER_ID,
        receiverId: CLEARINGHOUSE.id,
        receiverName: CLEARINGHOUSE.name,
        claims: documents,
      });
      const problems = checkEnvelope(content);
      if (problems.length > 0) throw new Error(`Generated 837 failed its structure check: ${problems.join("; ")}`);

      const submission = await tx.claimSubmission.create({
        data: {
          interchangeControlNumber,
          type,
          fileName: `837${type === "INSTITUTIONAL" ? "I" : "P"}_${String(interchangeControlNumber).padStart(9, "0")}.x12`,
          content,
          claimCount: group.length,
          createdById: user.id,
          createdAt,
        },
        select: { id: true },
      });
      const { count } = await tx.claim.updateMany({
        where: { id: { in: group.map((c) => c.id) }, status: "SCRUBBED" },
        data: { status: "SUBMITTED", submittedAt: createdAt, submittedById: user.id, submissionId: submission.id },
      });
      if (count !== group.length) throw new Error("CLAIMS_CHANGED");
      for (const claim of group) {
        // The billed amount goes on the hospital account ledger, owed by the payer.
        await tx.ledgerEntry.create({
          data: {
            encounterId: claim.encounterId,
            claimId: claim.id,
            bucket: "INSURANCE",
            type: "CHARGE",
            amountCents: claim.totalChargeCents,
            description: "Claim billed to payer",
            postedById: user.id,
            postedAt: createdAt,
          },
        });
        if (claim.replacesClaimId) await closeReplacedClaim(tx, user, claim.replacesClaimId, claim.claimNumber);
        // Sending PHI outside the hospital is an EXPORT in the audit log.
        await auditUserAction(
          user,
          { action: "EXPORT", entityType: "Claim", entityId: claim.id, patientId: claim.encounter.patientId, details: { submissionId: submission.id, format: "X12 837" } },
          tx,
        );
      }
      return true;
    }, { timeout: 60_000 }).catch((error: unknown) => {
      if (error instanceof Error && (error.message === "CLAIMS_CHANGED" || error.message === "ORIGINAL_CHANGED")) return error.message;
      throw error;
    });
    if (done === "ORIGINAL_CHANGED") return { ok: false, error: "The claim being replaced changed (appealed or closed). Reload and check it." };
    if (done !== true) return { ok: false, error: "Some claims were changed by someone else. Reload and try again." };
    files += 1;
  }
  return { ok: true, value: { files, claims: claims.length } };
}

/**
 * A replacement claim (frequency 7) was sent: the original is closed and its charges move
 * to the replacement (REVERSAL rows), so the account isn't billed twice. The payer's own
 * reversal of the original decision arrives later in an 835.
 */
async function closeReplacedClaim(tx: Prisma.TransactionClient, user: CurrentUser, originalId: string, replacementNumber: string) {
  await tx.$queryRaw`SELECT 1 FROM "claim" WHERE "id" = ${originalId} FOR UPDATE`;
  const original = await tx.claim.findUniqueOrThrow({ where: { id: originalId }, select: { status: true, encounter: { select: { patientId: true } } } });
  if (!["PAID", "PARTIALLY_PAID", "DENIED"].includes(original.status)) throw new Error("ORIGINAL_CHANGED");
  const charges = await tx.ledgerEntry.findMany({ where: { claimId: originalId, type: "CHARGE", reversedBy: null } });
  for (const charge of charges) {
    await tx.ledgerEntry.create({
      data: {
        encounterId: charge.encounterId,
        claimId: charge.claimId,
        bucket: charge.bucket,
        type: "REVERSAL",
        amountCents: -charge.amountCents,
        reversesEntryId: charge.id,
        description: `Charges moved to replacement claim ${replacementNumber}`,
        postedById: user.id,
      },
    });
  }
  await tx.claim.update({ where: { id: originalId }, data: { status: "CLOSED" } });
  await tx.claimNote.create({ data: { claimId: originalId, kind: "SYSTEM", text: `Replaced by ${replacementNumber} (frequency 7), sent to the payer.`, authorId: user.id } });
  await auditUserAction(
    user,
    { action: "UPDATE", entityType: "Claim", entityId: originalId, patientId: original.encounter.patientId, details: { status: { from: original.status, to: "CLOSED" }, replacedBy: replacementNumber } },
    tx,
  );
}

/** Coding mistake found while billing: drop the unsubmitted claims and reopen coding. */
export async function returnEncounterToCoding(user: CurrentUser, encounterId: string): Promise<Outcome<null>> {
  const encounter = await db.encounter.findUnique({
    where: { id: encounterId },
    select: { status: true, patientId: true, claims: { select: { id: true, status: true } } },
  });
  if (!encounter) return { ok: false, error: "Encounter not found." };
  if (encounter.status !== "BILLED") return { ok: false, error: "Only billed encounters can go back to coding." };
  if (encounter.claims.some((c) => c.status !== "DRAFT" && c.status !== "SCRUBBED")) {
    return { ok: false, error: "A claim has already been submitted. Fix it with a corrected (replacement) claim instead." };
  }

  const done = await db.$transaction(async (tx) => {
    const { count } = await tx.encounter.updateMany({
      where: { id: encounterId, status: "BILLED" },
      data: { status: "DISCHARGED", codedAt: null, codedById: null },
    });
    if (count === 0) return false;
    // Drafts were never sent, so removing them is safe (the database refuses for submitted claims).
    await tx.claim.deleteMany({ where: { encounterId, status: { in: ["DRAFT", "SCRUBBED"] } } });
    await auditUserAction(
      user,
      {
        action: "UPDATE",
        entityType: "Encounter",
        entityId: encounterId,
        patientId: encounter.patientId,
        details: { status: { from: "BILLED", to: "DISCHARGED" }, draftClaimsRemoved: encounter.claims.map((c) => c.id) },
      },
      tx,
    );
    return true;
  });
  if (!done) return { ok: false, error: "This encounter was changed by someone else. Reload the page." };
  return { ok: true, value: null };
}
