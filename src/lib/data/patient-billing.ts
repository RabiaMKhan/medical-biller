// Data access for statements and patient balances. Role check + VIEW audit.
import "server-only";
import { auditUserAction } from "../audit";
import { db } from "../db";
import { openPatientVisits, patientBalances } from "../patient-billing/service";
import { loadStatementDocument } from "../patient-billing/statement";
import { assertCan, type CurrentUser } from "../session";

export const STATEMENT_VIEWS = {
  due: { label: "Due for a statement" },
  balances: { label: "All patient balances" },
  sent: { label: "Sent statements" },
} as const;
export type StatementView = keyof typeof STATEMENT_VIEWS;

export const STATEMENTS_PAGE_SIZE = 25;

const patientSelect = { id: true, mrn: true, firstName: true, middleName: true, lastName: true } as const;

/** Patients who owe money (all, or only those due a statement), biggest balance first. */
export async function listPatientBalances(user: CurrentUser, options: { dueOnly: boolean; page: number }) {
  assertCan(user, { payment: ["read"] });
  const all = await patientBalances();
  const rows = (options.dueOnly ? all.filter((p) => p.due) : all).sort((a, b) => b.balanceCents - a.balanceCents);
  const pageRows = rows.slice((options.page - 1) * STATEMENTS_PAGE_SIZE, options.page * STATEMENTS_PAGE_SIZE);
  const patients = await db.patient.findMany({ where: { id: { in: pageRows.map((r) => r.patientId) } }, select: patientSelect });
  const byId = new Map(patients.map((p) => [p.id, p]));
  await auditUserAction(user, { action: "VIEW", entityType: "PatientBalanceList", details: { dueOnly: options.dueOnly, page: options.page, resultCount: pageRows.length } });
  return {
    rows: pageRows.map((r) => ({ ...r, patient: byId.get(r.patientId)! })).filter((r) => r.patient),
    total: rows.length,
    dueCount: all.filter((p) => p.due).length,
    totalCents: rows.reduce((sum, r) => sum + r.balanceCents, 0),
    pageCount: Math.max(1, Math.ceil(rows.length / STATEMENTS_PAGE_SIZE)),
  };
}

export async function listSentStatements(user: CurrentUser, page: number) {
  assertCan(user, { payment: ["read"] });
  const [rows, total] = await Promise.all([
    db.patientStatement.findMany({
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * STATEMENTS_PAGE_SIZE,
      take: STATEMENTS_PAGE_SIZE,
      select: {
        id: true,
        statementNumber: true,
        noticeNumber: true,
        statementDate: true,
        dueDate: true,
        balanceCents: true,
        createdBy: { select: { name: true } },
        patient: { select: patientSelect },
      },
    }),
    db.patientStatement.count(),
  ]);
  await auditUserAction(user, { action: "VIEW", entityType: "StatementList", details: { page, resultCount: rows.length } });
  return { rows, total, pageCount: Math.max(1, Math.ceil(total / STATEMENTS_PAGE_SIZE)) };
}

/** Patient chart: balance by visit, statements and receipts. */
export async function getPatientBilling(user: CurrentUser, patientId: string) {
  assertCan(user, { payment: ["read"] });
  const [visits, insurance, statements, receipts] = await Promise.all([
    openPatientVisits(db, patientId),
    db.ledgerEntry.aggregate({ where: { bucket: "INSURANCE", encounter: { patientId } }, _sum: { amountCents: true } }),
    db.patientStatement.findMany({
      where: { patientId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, statementNumber: true, noticeNumber: true, statementDate: true, dueDate: true, balanceCents: true },
    }),
    db.patientPayment.findMany({
      where: { patientId },
      orderBy: [{ receivedOn: "desc" }, { postedAt: "desc" }],
      take: 10,
      select: { id: true, receiptNumber: true, amountCents: true, method: true, reference: true, receivedOn: true, postedBy: { select: { name: true } } },
    }),
  ]);
  const accounts = await db.encounter.findMany({ where: { id: { in: visits.map((v) => v.encounterId) } }, select: { id: true, accountNumber: true, arrivedAt: true, type: true } });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return {
    visits: visits.map((v) => ({ ...v, encounter: byId.get(v.encounterId)! })),
    patientCents: visits.reduce((sum, v) => sum + v.balanceCents, 0),
    insuranceCents: insurance._sum.amountCents ?? 0,
    statements,
    receipts,
  };
}

/** The statement for the PDF route (the route logs the EXPORT). */
export async function getStatementForPdf(user: CurrentUser, statementId: string) {
  assertCan(user, { payment: ["read"] });
  const statement = await db.patientStatement.findUnique({ where: { id: statementId }, select: { id: true, patientId: true, statementNumber: true } });
  if (!statement) return null;
  const document = await loadStatementDocument(statementId);
  return document ? { ...statement, document } : null;
}
