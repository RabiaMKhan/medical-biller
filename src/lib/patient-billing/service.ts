// Patient billing on the server (UC-16): self-pay visits, patient payments (receipts)
// and statements. Money changes lock the patient row so two clerks can't apply the
// same balance twice, and every change is audited in the same transaction.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { PatientPaymentMethod } from "@/generated/prisma/enums";
import { auditUserAction } from "../audit";
import { findPrimaryCoverage } from "../claims/service";
import { addDays, hospitalToday } from "../dates";
import { db } from "../db";
import { formatCents } from "../money";
import type { CurrentUser } from "../session";
import { allocatePayment, isStatementDue, NOTICE_WINDOW_DAYS, PAYMENT_METHOD_LABELS, statementDueDate } from "./rules";

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };
type Tx = Prisma.TransactionClient;

class Refused extends Error {}

async function attempt<T>(work: (tx: Tx) => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await db.$transaction(work, { timeout: 60_000 }) };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    throw error;
  }
}

/** Open patient balance per visit, oldest visit first. */
export async function openPatientVisits(client: Tx | typeof db, patientId: string) {
  const sums = await client.ledgerEntry.groupBy({
    by: ["encounterId"],
    where: { bucket: "PATIENT", encounter: { patientId } },
    _sum: { amountCents: true },
  });
  const encounters = await client.encounter.findMany({
    where: { id: { in: sums.map((s) => s.encounterId) } },
    select: { id: true, arrivedAt: true },
    orderBy: { arrivedAt: "asc" },
  });
  const balance = new Map(sums.map((s) => [s.encounterId, s._sum.amountCents ?? 0]));
  return encounters.map((e) => ({ encounterId: e.id, balanceCents: balance.get(e.id) ?? 0 })).filter((v) => v.balanceCents > 0);
}

/**
 * A coded visit with no insurance on the date of service: the charges go straight to the
 * patient's balance (no claim). The visit becomes BILLED and shows on the next statement.
 */
export function billSelfPay(user: CurrentUser, encounterId: string) {
  return attempt(async (tx) => {
    const encounter = await tx.encounter.findUnique({
      where: { id: encounterId },
      select: { status: true, patientId: true, arrivedAt: true, charges: { select: { totalCents: true } } },
    });
    if (!encounter) throw new Refused("Encounter not found.");
    if (encounter.status !== "CODED") throw new Refused("Only coded visits can be billed.");
    if (await findPrimaryCoverage(encounter.patientId, hospitalToday(encounter.arrivedAt))) {
      throw new Refused("This visit has insurance on the date of service: build claims instead.");
    }
    const totalCents = encounter.charges.reduce((sum, c) => sum + c.totalCents, 0);
    if (totalCents <= 0) throw new Refused("There are no charges to bill on this visit.");

    const { count } = await tx.encounter.updateMany({ where: { id: encounterId, status: "CODED" }, data: { status: "BILLED" } });
    if (count === 0) throw new Refused("This visit was changed by someone else. Reload the page.");
    await tx.ledgerEntry.create({
      data: { encounterId, bucket: "PATIENT", type: "CHARGE", amountCents: totalCents, description: "Self-pay visit (no insurance)", postedById: user.id },
    });
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Encounter", entityId: encounterId, patientId: encounter.patientId, details: { status: { from: "CODED", to: "BILLED" }, selfPay: true, chargeCents: totalCents } },
      tx,
    );
    return null;
  });
}

export type PaymentInput = {
  patientId: string;
  amountCents: number;
  method: PatientPaymentMethod;
  reference: string | null;
  receivedOn: Date;
};

/** A patient pays: one receipt, applied to the oldest open visits first. */
export function postPatientPayment(user: CurrentUser, input: PaymentInput) {
  return attempt(async (tx) => {
    // Lock the patient: two payments at once must not both use the same open balance.
    await tx.$queryRaw`SELECT 1 FROM "patient" WHERE "id" = ${input.patientId} FOR UPDATE`;
    const visits = await openPatientVisits(tx, input.patientId);
    const owed = visits.reduce((sum, v) => sum + v.balanceCents, 0);
    if (owed === 0) throw new Refused("The patient doesn't owe anything right now.");
    if (input.amountCents > owed) {
      throw new Refused(`That's more than the patient owes (${formatCents(owed)}). Credit balances and refunds aren't handled yet.`);
    }
    const parts = allocatePayment(visits, input.amountCents);
    const receipt = await tx.patientPayment.create({
      data: {
        patientId: input.patientId,
        amountCents: input.amountCents,
        method: input.method,
        reference: input.reference,
        receivedOn: input.receivedOn,
        postedById: user.id,
      },
      select: { id: true, receiptNumber: true },
    });
    await tx.ledgerEntry.createMany({
      data: parts.map((part) => ({
        encounterId: part.encounterId,
        bucket: "PATIENT" as const,
        type: "PATIENT_PAYMENT" as const,
        amountCents: -part.amountCents,
        description: `Patient payment, ${PAYMENT_METHOD_LABELS[input.method].toLowerCase()} (receipt ${receipt.receiptNumber})`,
        patientPaymentId: receipt.id,
        postedById: user.id,
      })),
    });
    await auditUserAction(
      user,
      {
        action: "CREATE",
        entityType: "PatientPayment",
        entityId: receipt.id,
        patientId: input.patientId,
        details: { amountCents: input.amountCents, method: input.method, visits: parts.length },
      },
      tx,
    );
    return { receiptNumber: receipt.receiptNumber, visits: parts.length };
  });
}

/** Statement header for one patient, or null when nothing is owed. */
async function createStatement(tx: Tx, user: CurrentUser, patientId: string, today: Date) {
  await tx.$queryRaw`SELECT 1 FROM "patient" WHERE "id" = ${patientId} FOR UPDATE`;
  const visits = await openPatientVisits(tx, patientId);
  const balanceCents = visits.reduce((sum, v) => sum + v.balanceCents, 0);
  if (balanceCents <= 0) return null;
  const recent = await tx.patientStatement.count({ where: { patientId, statementDate: { gte: addDays(today, -NOTICE_WINDOW_DAYS) } } });
  const statement = await tx.patientStatement.create({
    data: { patientId, noticeNumber: recent + 1, statementDate: today, dueDate: statementDueDate(today), balanceCents, createdById: user.id },
    select: { id: true },
  });
  await auditUserAction(
    user,
    { action: "CREATE", entityType: "PatientStatement", entityId: statement.id, patientId, details: { balanceCents, noticeNumber: recent + 1, visits: visits.length } },
    tx,
  );
  return statement.id;
}

/** UC-16: a statement for one patient (even if one went out recently: the biller decided). */
export async function createPatientStatement(user: CurrentUser, patientId: string): Promise<Outcome<string>> {
  const result = await attempt((tx) => createStatement(tx, user, patientId, hospitalToday()));
  if (!result.ok) return result;
  if (!result.value) return { ok: false, error: "The patient doesn't owe anything, so there's nothing to bill." };
  return { ok: true, value: result.value };
}

/** Patients who owe money, with their last statement. Used by the statements queue and the batch run. */
export async function patientBalances() {
  const sums = await db.ledgerEntry.groupBy({ by: ["encounterId"], where: { bucket: "PATIENT" }, _sum: { amountCents: true } });
  const open = sums.filter((s) => (s._sum.amountCents ?? 0) !== 0);
  const encounters = await db.encounter.findMany({ where: { id: { in: open.map((s) => s.encounterId) } }, select: { id: true, patientId: true, arrivedAt: true } });
  const byEncounter = new Map(open.map((s) => [s.encounterId, s._sum.amountCents ?? 0]));
  const patients = new Map<string, { balanceCents: number; visits: number; oldestVisit: Date }>();
  for (const e of encounters) {
    const cents = byEncounter.get(e.id) ?? 0;
    const current = patients.get(e.patientId) ?? { balanceCents: 0, visits: 0, oldestVisit: e.arrivedAt };
    patients.set(e.patientId, {
      balanceCents: current.balanceCents + cents,
      visits: current.visits + (cents > 0 ? 1 : 0),
      oldestVisit: e.arrivedAt < current.oldestVisit ? e.arrivedAt : current.oldestVisit,
    });
  }
  const lastStatements = await db.patientStatement.groupBy({ by: ["patientId"], where: { patientId: { in: [...patients.keys()] } }, _max: { statementDate: true } });
  const last = new Map(lastStatements.map((s) => [s.patientId, s._max.statementDate]));
  const today = hospitalToday();
  return [...patients.entries()]
    .filter(([, p]) => p.balanceCents > 0)
    .map(([patientId, p]) => ({ patientId, ...p, lastStatementDate: last.get(patientId) ?? null, due: isStatementDue(p.balanceCents, last.get(patientId) ?? null, today) }));
}

/** The monthly statement run: every patient who owes money and is due (up to 200 at a time). */
export async function runStatementCycle(user: CurrentUser): Promise<Outcome<{ created: number }>> {
  const due = (await patientBalances()).filter((p) => p.due).slice(0, 200);
  if (due.length === 0) return { ok: false, error: "No statements are due." };
  const today = hospitalToday();
  let created = 0;
  for (const patient of due) {
    const result = await attempt((tx) => createStatement(tx, user, patient.patientId, today));
    if (result.ok && result.value) created += 1;
  }
  return { ok: true, value: { created } };
}
