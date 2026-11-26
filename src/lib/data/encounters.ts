import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { EncounterType } from "@/generated/prisma/enums";
import { auditUserAction } from "../audit";
import { hospitalToday } from "../dates";
import { db } from "../db";
import { can } from "../permissions";
import { assertCan, type CurrentUser } from "../session";

export const ENCOUNTER_PAGE_SIZE = 25;

/** Work queues on the encounters screen. */
export const ENCOUNTER_VIEWS = {
  active: { label: "In department", where: { status: "ARRIVED" }, orderBy: { arrivedAt: "asc" } },
  coding: { label: "Awaiting coding", where: { status: "DISCHARGED" }, orderBy: { dischargedAt: "asc" } },
  all: { label: "All encounters", where: {}, orderBy: { arrivedAt: "desc" } },
} as const satisfies Record<
  string,
  { label: string; where: Prisma.EncounterWhereInput; orderBy: Prisma.EncounterOrderByWithRelationInput }
>;
export type EncounterView = keyof typeof ENCOUNTER_VIEWS;

export async function listEncounters(
  user: CurrentUser,
  options: { view: EncounterView; type: EncounterType | null; page: number },
) {
  assertCan(user, { encounter: ["read"] });
  const view = ENCOUNTER_VIEWS[options.view];
  const where: Prisma.EncounterWhereInput = { ...view.where, ...(options.type ? { type: options.type } : {}) };

  const [rows, total, queueCounts] = await Promise.all([
    db.encounter.findMany({
      where,
      // Oldest first in work queues (longest wait on top), newest first in "all".
      orderBy: [view.orderBy, { accountNumber: "asc" }],
      skip: (options.page - 1) * ENCOUNTER_PAGE_SIZE,
      take: ENCOUNTER_PAGE_SIZE,
      select: {
        id: true,
        accountNumber: true,
        type: true,
        status: true,
        arrivedAt: true,
        dischargedAt: true,
        chiefComplaint: true,
        patient: { select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true } },
        department: { select: { name: true } },
        attendingProvider: { select: { lastName: true, credential: true } },
      },
    }),
    db.encounter.count({ where }),
    db.encounter.groupBy({ by: ["status"], where: { status: { in: ["ARRIVED", "DISCHARGED"] } }, _count: true }),
  ]);

  await auditUserAction(user, {
    action: "VIEW",
    entityType: "EncounterList",
    details: { view: options.view, type: options.type, page: options.page, resultCount: rows.length },
  });

  const countOf = (status: string) => queueCounts.find((q) => q.status === status)?._count ?? 0;
  return {
    rows,
    total,
    pageCount: Math.max(1, Math.ceil(total / ENCOUNTER_PAGE_SIZE)),
    queueCounts: { active: countOf("ARRIVED"), coding: countOf("DISCHARGED") },
  };
}

export async function getEncounter(user: CurrentUser, encounterId: string) {
  assertCan(user, { encounter: ["read"] });
  const encounter = await db.encounter.findUnique({
    where: { id: encounterId },
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true, sex: true } },
      facility: { select: { name: true } },
      department: { select: { code: true, name: true } },
      attendingProvider: { select: { firstName: true, lastName: true, credential: true, npi: true, specialty: true } },
    },
  });
  if (!encounter) return null;

  // Coverage in force on the date of service: what billing will use for this visit.
  const serviceDate = hospitalToday(encounter.arrivedAt);
  const coverages = can(user.role, { coverage: ["read"] })
    ? await db.coverage.findMany({
        where: {
          patientId: encounter.patientId,
          effectiveFrom: { lte: serviceDate },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: serviceDate } }],
        },
        orderBy: { priority: "asc" },
        select: { id: true, priority: true, memberId: true, active: true, payer: { select: { name: true } } },
      })
    : null;

  await auditUserAction(user, {
    action: "VIEW",
    entityType: "Encounter",
    entityId: encounterId,
    patientId: encounter.patientId,
  });

  return { encounter, coverages, serviceDate };
}

/** An ED patient can only be in the department once at a time. */
export async function findOpenEdVisit(patientId: string) {
  return db.encounter.findFirst({
    where: { patientId, type: "EMERGENCY", status: "ARRIVED" },
    select: { id: true, accountNumber: true },
  });
}
