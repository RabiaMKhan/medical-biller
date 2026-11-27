// Billing history for the demo: coded visits older than three weeks are billed, sent,
// paid or denied by the demo payer, and patients get statements and pay (or don't),
// with past dates. It reuses the app's pure rules (claim builder, scrubber, demo payer,
// 835 writer, posting rules), so the history follows the same logic as live work.
// Runs once: it skips when payer payments older than a week already exist.
import { createHash } from "node:crypto";
import type { PrismaClient } from "../src/generated/prisma/client";
import { buildClaimDrafts } from "../src/lib/claims/build";
import { hasErrors, scrubClaim } from "../src/lib/claims/scrubber";
import { addDays, hospitalToday, parseHospitalDateTime, toDateInput } from "../src/lib/dates";
import { stableHash } from "../src/lib/eligibility";
import { adjustmentCategory } from "../src/lib/payments/codes";
import { adjudicate } from "../src/lib/payments/mock-payer";
import { planPosting } from "../src/lib/payments/posting";
import { allocatePayment, statementDueDate } from "../src/lib/patient-billing/rules";
import { build835, type RemitClaim } from "../src/lib/x12/835";

const SUBMITTER_ID = "MAPLERIDGE01";
const BILL_AFTER_DAYS = 21; // visits older than this were billed in the past

/** A moment on the hospital clock: day + hh:mm (Chicago time). */
const at = (day: Date, hhmm: string) => parseHospitalDateTime(`${toDateInput(day)}T${hhmm}`)!;
/** Payers pay on a weekly cycle: each payer has its own weekday (Mon–Fri). */
const payerPayday = (payerId: string, earliest: Date) => {
  const weekday = 1 + (stableHash(payerId) % 5);
  return addDays(earliest, (weekday - earliest.getUTCDay() + 7) % 7);
};
/** Repeatable "random" whole number in [min, max] for a key. */
const pick = (key: string, min: number, max: number) => min + (stableHash(key) % (max - min + 1));

type Posted = { encounterId: string; patientId: string; bucket: "PATIENT"; amountCents: number; on: Date };

export async function seedBillingHistory(db: PrismaClient) {
  const today = hospitalToday();
  if ((await db.remittance.count({ where: { paymentDate: { lt: addDays(today, -7) } } })) > 0) return null;

  const [biller, manager, facility] = await Promise.all([
    db.user.findFirstOrThrow({ where: { role: "biller" }, select: { id: true } }),
    db.user.findFirstOrThrow({ where: { role: "revenue_manager" }, select: { id: true } }),
    db.facility.findFirstOrThrow(),
  ]);
  const providers = new Map((await db.provider.findMany({ select: { id: true, npi: true } })).map((p) => [p.id, p.npi]));
  const encounters = await db.encounter.findMany({
    where: { status: "CODED", arrivedAt: { lt: at(addDays(today, -BILL_AFTER_DAYS), "00:00") } },
    orderBy: { arrivedAt: "asc" },
    include: {
      patient: { include: { coverages: { where: { priority: "PRIMARY" }, include: { payer: true } } } },
      diagnoses: { orderBy: { sequence: "asc" }, select: { diagnosisCode: { select: { code: true } } } },
      charges: true,
    },
  });

  const counts = { claims: 0, heldBack: 0, selfPay: 0, remittances: 0, statements: 0, payments: 0, writeOffs: 0 };
  const patientRows: Posted[] = [];
  const decisions = new Map<string, { payerId: string; paymentDate: Date; claimId: string; remit: RemitClaim }[]>();

  for (const encounter of encounters) {
    const serviceDate = hospitalToday(encounter.arrivedAt);
    const billedOn = addDays(serviceDate, pick(`${encounter.id}:bill`, 3, 9));
    const coverage = encounter.patient.coverages.find((c) => c.effectiveFrom <= serviceDate && (!c.effectiveTo || c.effectiveTo >= serviceDate));

    if (!coverage) {
      // Self-pay: the charges go straight to the patient.
      const cents = encounter.charges.reduce((sum, c) => sum + c.totalCents, 0);
      if (cents > 0) {
        await db.encounter.update({ where: { id: encounter.id }, data: { status: "BILLED" } });
        await db.ledgerEntry.create({
          data: { encounterId: encounter.id, bucket: "PATIENT", type: "CHARGE", amountCents: cents, description: "Self-pay visit (no insurance)", postedById: biller.id, postedAt: at(billedOn, "10:00") },
        });
        patientRows.push({ encounterId: encounter.id, patientId: encounter.patientId, bucket: "PATIENT", amountCents: cents, on: billedOn });
        counts.selfPay += 1;
      }
      continue;
    }

    const drafts = buildClaimDrafts({
      encounterType: encounter.type,
      serviceWindow: { from: serviceDate, to: hospitalToday(encounter.dischargedAt ?? encounter.arrivedAt) },
      diagnosisCodes: encounter.diagnoses.map((d) => d.diagnosisCode.code),
      charges: encounter.charges,
    });
    if (drafts.length === 0) continue;
    await db.encounter.update({ where: { id: encounter.id }, data: { status: "BILLED" } });
    for (const draft of drafts) {
      const findings = scrubClaim({
        today: billedOn,
        claim: { ...draft, priorAuthNumber: null },
        admissionTypeCode: encounter.admissionTypeCode,
        patient: encounter.patient,
        coverage,
        payer: coverage.payer,
        billingNpi: facility.npi,
        attendingNpi: providers.get(encounter.attendingProviderId) ?? "",
        renderingNpi: draft.renderingProviderId ? (providers.get(draft.renderingProviderId) ?? null) : null,
      });
      const blocked = hasErrors(findings);
      const claim = await db.claim.create({
        data: {
          encounterId: encounter.id,
          coverageId: coverage.id,
          payerId: coverage.payerId,
          type: draft.type,
          status: blocked ? "DRAFT" : "SUBMITTED",
          billTypeCode: draft.billTypeCode,
          placeOfServiceCode: draft.placeOfServiceCode,
          attendingProviderId: encounter.attendingProviderId,
          renderingProviderId: draft.renderingProviderId,
          statementFrom: draft.statementFrom,
          statementTo: draft.statementTo,
          totalChargeCents: draft.totalChargeCents,
          diagnosisCodes: draft.diagnosisCodes,
          createdById: biller.id,
          createdAt: at(billedOn, "09:00"),
          scrubbedAt: at(billedOn, "09:00"),
          submittedAt: blocked ? null : at(billedOn, "09:30"),
          submittedById: blocked ? null : biller.id,
          lines: { create: draft.lines },
          edits: { create: findings },
        },
        select: { id: true, claimNumber: true },
      });
      counts.claims += 1;
      if (blocked) {
        counts.heldBack += 1;
        continue;
      }
      await db.ledgerEntry.create({
        data: { encounterId: encounter.id, claimId: claim.id, bucket: "INSURANCE", type: "CHARGE", amountCents: draft.totalChargeCents, description: "Claim billed to payer", postedById: biller.id, postedAt: at(billedOn, "09:30") },
      });

      const paymentDate = payerPayday(coverage.payerId, addDays(billedOn, pick(`${claim.id}:pay`, 12, 30)));
      const acceptedAt = at(addDays(billedOn, 1), "06:00");
      if (paymentDate >= addDays(today, -2)) {
        // Still with the payer.
        await db.claim.update({ where: { id: claim.id }, data: { status: "ACCEPTED", acceptedAt } });
        continue;
      }
      await db.claim.update({ where: { id: claim.id }, data: { acceptedAt } });
      const remit = adjudicate(
        {
          claimNumber: claim.claimNumber,
          type: draft.type,
          frequencyCode: "1",
          encounterType: encounter.type,
          billTypeCode: draft.billTypeCode,
          placeOfServiceCode: draft.placeOfServiceCode,
          statementFrom: draft.statementFrom,
          statementTo: draft.statementTo,
          payer: { type: coverage.payer.type, ediPayerId: coverage.payer.ediPayerId },
          coverage,
          patient: encounter.patient,
          lines: draft.lines,
          adjudicationCount: 0,
        },
        { paymentDate, allowRandomDenials: true },
      );
      remit.patientControlNumber = claim.claimNumber; // history: everything matched
      const key = `${coverage.payerId}:${toDateInput(paymentDate)}`;
      decisions.set(key, [...(decisions.get(key) ?? []), { payerId: coverage.payerId, paymentDate, claimId: claim.id, remit }]);
    }
  }

  // ── 835 files: one per payer per payment date, posted the way the importer posts ──
  const payers = new Map((await db.payer.findMany()).map((p) => [p.id, p]));
  for (const [key, group] of [...decisions.entries()].sort((a, b) => a[1][0].paymentDate.getTime() - b[1][0].paymentDate.getTime())) {
    const payer = payers.get(group[0].payerId)!;
    const paymentDate = group[0].paymentDate;
    const postedAt = at(paymentDate, "08:15");
    const content = build835({
      interchangeControlNumber: pick(`${key}:isa`, 100_000_000, 999_999_999),
      createdAt: at(paymentDate, "06:00"),
      payer: { name: payer.name, ediPayerId: payer.ediPayerId, address: { line1: payer.addressLine1, line2: null, city: payer.city, state: payer.state, zip: payer.zip } },
      payee: { name: facility.name, npi: facility.npi, taxId: facility.taxId },
      receiverId: SUBMITTER_ID,
      traceNumber: `CHK${pick(`${key}:trace`, 10_000_000, 99_999_999)}`,
      payerIdentifier: `1${String(stableHash(payer.ediPayerId) % 1_000_000_000).padStart(9, "0")}`,
      paymentDate,
      claims: group.map((g) => g.remit),
    });
    const remittance = await db.remittance.create({
      data: {
        fileName: `835_${payer.ediPayerId}_${toDateInput(paymentDate).replaceAll("-", "")}.x12`,
        content,
        contentSha256: createHash("sha256").update(content).digest("hex"),
        source: "MOCK_PAYER",
        payerId: payer.id,
        payerName: payer.name.toUpperCase(),
        payerIdentifier: `1${String(stableHash(payer.ediPayerId) % 1_000_000_000).padStart(9, "0")}`,
        traceNumber: `CHK${pick(`${key}:trace`, 10_000_000, 99_999_999)}`,
        paymentMethod: group.some((g) => g.remit.paidCents > 0) ? "CHK" : "NON",
        paymentCents: group.reduce((sum, g) => sum + g.remit.paidCents, 0),
        paymentDate,
        importedById: biller.id,
        importedAt: postedAt,
      },
      select: { id: true, traceNumber: true },
    });
    counts.remittances += 1;

    for (const [index, { claimId, remit }] of group.entries()) {
      const claim = await db.claim.findUniqueOrThrow({ where: { id: claimId }, select: { encounterId: true, encounter: { select: { patientId: true } } } });
      const remittanceClaim = await db.remittanceClaim.create({
        data: {
          remittanceId: remittance.id,
          sequence: index + 1,
          patientControlNumber: remit.patientControlNumber,
          statusCode: remit.statusCode,
          chargeCents: remit.chargeCents,
          paidCents: remit.paidCents,
          patientResponsibilityCents: remit.patientResponsibilityCents,
          payerClaimControlNumber: remit.payerClaimControlNumber,
          patientName: remit.patient ? `${remit.patient.lastName}, ${remit.patient.firstName}`.toUpperCase() : null,
          remarkCodes: remit.remarkCodes,
          claimId,
          postingStatus: "POSTED",
          postedAt,
          postedById: biller.id,
        },
        select: { id: true },
      });
      const adjustments: { groupCode: string; reasonCode: string; amountCents: number; category: ReturnType<typeof adjustmentCategory> }[] = [];
      for (const [lineIndex, line] of remit.lines.entries()) {
        const stored = await db.remittanceServiceLine.create({
          data: {
            remittanceClaimId: remittanceClaim.id,
            sequence: lineIndex + 1,
            lineItemControl: line.lineItemControl,
            procedureCode: line.procedureCode,
            modifiers: line.modifiers,
            revenueCode: line.revenueCode,
            chargeCents: line.chargeCents,
            paidCents: line.paidCents,
            allowedCents: line.allowedCents,
            units: line.units,
            serviceDate: line.serviceDate,
            remarkCodes: line.remarkCodes,
          },
          select: { id: true },
        });
        const rows = line.adjustments.map((a) => ({ ...a, category: adjustmentCategory(a.groupCode, a.reasonCode) }));
        adjustments.push(...rows);
        if (rows.length > 0) await db.remittanceAdjustment.createMany({ data: rows.map((a) => ({ ...a, remittanceClaimId: remittanceClaim.id, serviceLineId: stored.id })) });
      }
      const plan = planPosting({ statusCode: remit.statusCode, paidCents: remit.paidCents, patientResponsibilityCents: remit.patientResponsibilityCents, adjustments, replaced: false });
      if (plan.entries.length > 0) {
        await db.ledgerEntry.createMany({
          data: plan.entries.map((e) => ({ ...e, encounterId: claim.encounterId, claimId, remittanceClaimId: remittanceClaim.id, postedById: biller.id, postedAt })),
        });
      }
      for (const e of plan.entries) {
        if (e.bucket === "PATIENT") patientRows.push({ encounterId: claim.encounterId, patientId: claim.encounter.patientId, bucket: "PATIENT", amountCents: e.amountCents, on: paymentDate });
      }
      await db.claim.update({ where: { id: claimId }, data: { status: plan.status, adjudicatedAt: paymentDate, payerClaimControlNumber: remit.payerClaimControlNumber } });
      await db.claimNote.createMany({
        data: [
          { claimId, kind: "PAYER", text: "Accepted by the payer (277CA acknowledgement).", authorId: biller.id, createdAt: at(addDays(paymentDate, -10), "06:00") },
          { claimId, kind: "PAYER", text: `835 posted (trace ${remittance.traceNumber}).`, authorId: biller.id, createdAt: postedAt },
        ],
      });

      // Bundling denials (CO-97) more than 30 days old were written off, as most offices do.
      const bundled = adjustments.filter((a) => a.category === "DENIAL" && a.reasonCode === "97").reduce((s, a) => s + a.amountCents, 0);
      if (bundled > 0 && bundled === plan.deniedCents && paymentDate < addDays(today, -30)) {
        const decidedAt = at(addDays(paymentDate, 9), "14:00");
        const needsManager = bundled > 25_000;
        const request = await db.adjustmentRequest.create({
          data: {
            encounterId: claim.encounterId,
            claimId,
            amountCents: bundled,
            reasonCode: "DENIAL_BUNDLED",
            note: "Bundled per payer edit; not separately payable.",
            status: "APPROVED",
            requestedById: biller.id,
            requestedAt: at(addDays(paymentDate, 7), "11:00"),
            decidedById: needsManager ? manager.id : null,
            decidedAt,
          },
          select: { id: true },
        });
        await db.ledgerEntry.create({
          data: {
            encounterId: claim.encounterId,
            claimId,
            bucket: "INSURANCE",
            type: "WRITE_OFF",
            amountCents: -bundled,
            reasonCode: "DENIAL_BUNDLED",
            description: "Write-off: Denial: bundled service",
            adjustmentRequestId: request.id,
            postedById: needsManager ? manager.id : biller.id,
            postedAt: decidedAt,
          },
        });
        await db.claim.update({ where: { id: claimId }, data: { status: "CLOSED" } });
        counts.writeOffs += 1;
      }
    }
  }

  // ── Patients: statements every 28 days while they owe; most pay, some don't ──
  const byPatient = Map.groupBy(patientRows, (r) => r.patientId);
  for (const [patientId, rows] of byPatient) {
    const visits = new Map<string, number>();
    for (const r of rows) visits.set(r.encounterId, (visits.get(r.encounterId) ?? 0) + r.amountCents);
    const owed = () => [...visits.values()].reduce((s, c) => s + c, 0);
    if (owed() <= 0) continue;
    const order = await db.encounter.findMany({ where: { id: { in: [...visits.keys()] } }, orderBy: { arrivedAt: "asc" }, select: { id: true } });
    const behavior = pick(`${patientId}:pays`, 1, 100); // ≤55 pays in full, ≤70 pays half, else doesn't pay
    let statementDay = addDays(rows.reduce((latest, r) => (r.on > latest ? r.on : latest), rows[0].on), 5);
    let notice = 1;

    while (statementDay <= addDays(today, -1) && owed() > 0 && notice <= 3) {
      await db.patientStatement.create({
        data: {
          patientId,
          noticeNumber: notice,
          statementDate: statementDay,
          dueDate: statementDueDate(statementDay),
          balanceCents: owed(),
          createdById: biller.id,
          createdAt: at(statementDay, "07:00"),
        },
      });
      counts.statements += 1;

      const payDay = addDays(statementDay, pick(`${patientId}:${notice}:day`, 8, 24));
      const pays = notice === 1 ? behavior <= 70 : notice === 2 ? behavior <= 85 : false;
      if (pays && payDay <= addDays(today, -1)) {
        const amount = behavior <= 55 || notice === 2 ? owed() : Math.round(owed() / 2);
        const method = (["CARD", "CHECK", "ONLINE", "CASH"] as const)[stableHash(`${patientId}:${notice}:method`) % 4];
        const receipt = await db.patientPayment.create({
          data: {
            patientId,
            amountCents: amount,
            method,
            reference: method === "CHECK" ? String(pick(`${patientId}:check`, 1001, 9999)) : method === "CARD" ? `AUTH${pick(`${patientId}:auth`, 10000, 99999)}` : null,
            receivedOn: payDay,
            postedById: biller.id,
            postedAt: at(payDay, "11:30"),
          },
          select: { id: true, receiptNumber: true },
        });
        const parts = allocatePayment(order.map((e) => ({ encounterId: e.id, balanceCents: visits.get(e.id) ?? 0 })), amount);
        await db.ledgerEntry.createMany({
          data: parts.map((p) => ({
            encounterId: p.encounterId,
            bucket: "PATIENT" as const,
            type: "PATIENT_PAYMENT" as const,
            amountCents: -p.amountCents,
            description: `Patient payment, ${method === "ONLINE" ? "online portal" : method.toLowerCase()} (receipt ${receipt.receiptNumber})`,
            patientPaymentId: receipt.id,
            postedById: biller.id,
            postedAt: at(payDay, "11:30"),
          })),
        });
        for (const p of parts) visits.set(p.encounterId, (visits.get(p.encounterId) ?? 0) - p.amountCents);
        counts.payments += 1;
      }
      statementDay = addDays(statementDay, 28);
      notice += 1;
    }
  }

  return { ...counts, encounters: encounters.length };
}
