// Data access for the coding queue and the coding workspace.
// Same rules as patients.ts: role check here, minimum fields, VIEW audit row.
import "server-only";
import { auditUserAction } from "../audit";
import { hospitalToday } from "../dates";
import { db } from "../db";
import { can } from "../permissions";
import { assertCan, type CurrentUser } from "../session";

export const CODING_PAGE_SIZE = 25;
const DAY_MS = 24 * 60 * 60 * 1000;
export type CodingQueueView = "todo" | "coded";

export async function getCodingQueue(user: CurrentUser, options: { view: CodingQueueView; page: number }) {
  assertCan(user, { coding: ["read"] });
  const where = { status: options.view === "todo" ? ("DISCHARGED" as const) : ("CODED" as const) };

  const [rows, total, dnfb] = await Promise.all([
    db.encounter.findMany({
      where,
      // To-do: oldest discharge first (it has waited longest). Coded: newest first.
      orderBy: options.view === "todo" ? [{ dischargedAt: "asc" }] : [{ codedAt: "desc" }],
      skip: (options.page - 1) * CODING_PAGE_SIZE,
      take: CODING_PAGE_SIZE,
      select: {
        id: true,
        accountNumber: true,
        type: true,
        dischargedAt: true,
        codedAt: true,
        patient: { select: { mrn: true, firstName: true, middleName: true, lastName: true } },
        department: { select: { name: true } },
        codedBy: { select: { name: true } },
        _count: { select: { diagnoses: true, charges: true } },
      },
    }),
    db.encounter.count({ where }),
    // DNFB: discharged, not final billed. Visits and dollars waiting on coding.
    Promise.all([
      db.encounter.count({ where: { status: "DISCHARGED" } }),
      db.charge.aggregate({ _sum: { totalCents: true }, where: { encounter: { status: "DISCHARGED" } } }),
    ]),
  ]);

  const totals = await db.charge.groupBy({
    by: ["encounterId"],
    where: { encounterId: { in: rows.map((r) => r.id) } },
    _sum: { totalCents: true },
  });
  const totalFor = (id: string) => totals.find((t) => t.encounterId === id)?._sum.totalCents ?? 0;
  const now = Date.now();
  const daysSince = (date: Date | null) => (date ? Math.floor((now - date.getTime()) / DAY_MS) : 0);

  await auditUserAction(user, {
    action: "VIEW",
    entityType: "CodingQueue",
    details: { view: options.view, page: options.page, resultCount: rows.length },
  });

  return {
    rows: rows.map((row) => ({ ...row, totalCents: totalFor(row.id), daysWaiting: daysSince(row.dischargedAt) })),
    total,
    pageCount: Math.max(1, Math.ceil(total / CODING_PAGE_SIZE)),
    dnfb: { encounters: dnfb[0], cents: dnfb[1]._sum.totalCents ?? 0 },
  };
}

export async function getCodingWorkspace(user: CurrentUser, encounterId: string) {
  assertCan(user, { coding: ["read"], charge: ["read"] });
  const encounter = await db.encounter.findUnique({
    where: { id: encounterId },
    select: {
      id: true,
      accountNumber: true,
      type: true,
      status: true,
      arrivedAt: true,
      dischargedAt: true,
      chiefComplaint: true,
      dischargeStatusCode: true,
      codedAt: true,
      codedBy: { select: { name: true } },
      patient: { select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true, sex: true } },
      department: { select: { name: true } },
      attendingProvider: { select: { id: true, firstName: true, lastName: true, credential: true } },
      diagnoses: {
        orderBy: { sequence: "asc" },
        select: { sequence: true, diagnosisCode: { select: { code: true, description: true } } },
      },
      charges: {
        orderBy: { postedAt: "asc" },
        select: {
          id: true,
          serviceDate: true,
          quantity: true,
          unitPriceCents: true,
          totalCents: true,
          chargeType: true,
          revenueCode: true,
          procedureCode: true,
          modifiers: true,
          source: true,
          renderingProvider: { select: { lastName: true, credential: true } },
          reversesChargeId: true,
          postedAt: true,
          postedBy: { select: { name: true } },
          reversedBy: { select: { id: true } },
          chargeMasterItem: { select: { chargeCode: true, description: true } },
        },
      },
    },
  });
  if (!encounter) return null;

  await auditUserAction(user, {
    action: "VIEW",
    entityType: "Encounter",
    entityId: encounterId,
    patientId: encounter.patient.id,
    details: { purpose: "coding" },
  });

  return { ...encounter, serviceWindow: serviceWindow(encounter.arrivedAt, encounter.dischargedAt) };
}

export type CodingWorkspace = NonNullable<Awaited<ReturnType<typeof getCodingWorkspace>>>;
export type WorkspaceCharge = CodingWorkspace["charges"][number];

/** First and last hospital date of the visit (still open: up to today). */
export function serviceWindow(arrivedAt: Date, dischargedAt: Date | null) {
  return { from: hospitalToday(arrivedAt), to: hospitalToday(dischargedAt ?? new Date()) };
}

/** Code-set lookup. No patient data, so no audit row. */
export async function searchDiagnosisCodes(query: string) {
  const text = query.trim();
  const asCode = text.toUpperCase().replace(".", "");
  const looksLikeCode = /^[A-Z][0-9][0-9A-Z]{0,5}$/.test(asCode);
  return db.diagnosisCode.findMany({
    where: {
      active: true,
      ...(looksLikeCode
        ? { code: { startsWith: asCode } }
        : { description: { contains: text, mode: "insensitive" as const } }),
    },
    orderBy: { code: "asc" },
    take: 15,
    select: { code: true, description: true },
  });
}

/** CDM items with today's price, for the "add charge" picker. */
export function listChargeableItems() {
  const today = hospitalToday();
  return db.chargeMasterItem.findMany({
    where: { effectiveFrom: { lte: today }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] },
    orderBy: [{ chargeType: "asc" }, { department: { name: "asc" } }, { chargeCode: "asc" }],
    select: {
      chargeCode: true,
      description: true,
      chargeType: true,
      unitPriceCents: true,
      revenueCode: true,
      department: { select: { name: true } },
      procedureCode: { select: { code: true } },
    },
  });
}

export type ChargeableItem = Awaited<ReturnType<typeof listChargeableItems>>[number];

/** Encounter summary card: charge totals, plus the principal diagnosis for roles that can read coding. */
export async function getChargeSummary(user: CurrentUser, encounterId: string) {
  assertCan(user, { charge: ["read"] });
  const showCoding = can(user.role, { coding: ["read"] });
  const [sum, lines, principal, diagnosisCount] = await Promise.all([
    db.charge.aggregate({ where: { encounterId }, _sum: { totalCents: true } }),
    db.charge.count({ where: { encounterId } }),
    showCoding
      ? db.encounterDiagnosis.findFirst({
          where: { encounterId, sequence: 1 },
          select: { diagnosisCode: { select: { code: true, description: true } } },
        })
      : null,
    showCoding ? db.encounterDiagnosis.count({ where: { encounterId } }) : 0,
  ]);
  return { totalCents: sum._sum.totalCents ?? 0, lines, principal: principal?.diagnosisCode ?? null, diagnosisCount };
}
