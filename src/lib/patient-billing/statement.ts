// A patient statement as it was on the day it was made. The ledger is append-only, so the
// lines can always be rebuilt "as of" the statement: later payments never change an old statement.
import "server-only";
import { db } from "../db";
import { summarizeVisit, type VisitSummary } from "./rules";

export type StatementDocument = {
  statementNumber: string;
  noticeNumber: number;
  statementDate: Date;
  dueDate: Date;
  balanceCents: number;
  facility: { name: string; addressLine1: string; city: string; state: string; zip: string; phone: string };
  patient: { mrn: string; firstName: string; middleName: string | null; lastName: string; addressLine1: string; addressLine2: string | null; city: string; state: string; zip: string };
  visits: (VisitSummary & { accountNumber: string; serviceDate: Date; type: "EMERGENCY" | "OUTPATIENT"; department: string; chargesCents: number })[];
};

export async function loadStatementDocument(statementId: string): Promise<StatementDocument | null> {
  const statement = await db.patientStatement.findUnique({
    where: { id: statementId },
    include: {
      patient: {
        select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, addressLine1: true, addressLine2: true, city: true, state: true, zip: true },
      },
    },
  });
  if (!statement) return null;
  const asOf = statement.createdAt;
  const encounters = await db.encounter.findMany({
    where: { patientId: statement.patient.id, ledgerEntries: { some: { bucket: "PATIENT", postedAt: { lte: asOf } } } },
    orderBy: { arrivedAt: "asc" },
    select: {
      accountNumber: true,
      arrivedAt: true,
      type: true,
      department: { select: { name: true } },
      facility: { select: { name: true, addressLine1: true, city: true, state: true, zip: true, phone: true } },
      charges: { where: { postedAt: { lte: asOf } }, select: { totalCents: true } },
      ledgerEntries: { where: { postedAt: { lte: asOf } }, select: { bucket: true, type: true, amountCents: true } },
    },
  });
  const visits = encounters
    .map((e) => ({
      ...summarizeVisit(e.ledgerEntries),
      accountNumber: e.accountNumber,
      serviceDate: e.arrivedAt,
      type: e.type,
      department: e.department.name,
      chargesCents: e.charges.reduce((sum, c) => sum + c.totalCents, 0),
    }))
    .filter((v) => v.balanceCents > 0);
  const facility = encounters[0]?.facility ?? (await db.facility.findFirstOrThrow({ select: { name: true, addressLine1: true, city: true, state: true, zip: true, phone: true } }));

  return {
    statementNumber: statement.statementNumber,
    noticeNumber: statement.noticeNumber,
    statementDate: statement.statementDate,
    dueDate: statement.dueDate,
    balanceCents: statement.balanceCents,
    facility,
    patient: statement.patient,
    visits,
  };
}
