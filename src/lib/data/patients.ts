// Data access for patients and their coverage.
// Rules for every function that returns patient data (PHI):
//   1. check the role here (assertCan), not only in the page;
//   2. select only the fields the screen needs;
//   3. write a VIEW audit row before returning anything.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { auditUserAction } from "../audit";
import { db } from "../db";
import type { PatientSearchCriteria } from "../patient-search";
import { can } from "../permissions";
import { assertCan, type CurrentUser } from "../session";

export const SEARCH_LIMIT = 25;

const insensitive = (value: string) => ({ startsWith: value, mode: "insensitive" as const });

export async function searchPatients(user: CurrentUser, criteria: PatientSearchCriteria) {
  assertCan(user, { patient: ["read"] });

  const filters: Prisma.PatientWhereInput[] = criteria.names.map((name) => ({
    OR: [{ firstName: insensitive(name) }, { lastName: insensitive(name) }],
  }));
  if (criteria.mrn) filters.push({ mrn: criteria.mrn });
  if (criteria.dateOfBirth) filters.push({ dateOfBirth: criteria.dateOfBirth });
  if (criteria.accountNumber) filters.push({ encounters: { some: { accountNumber: criteria.accountNumber } } });

  const rows = await db.patient.findMany({
    where: { AND: filters },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { dateOfBirth: "asc" }],
    take: SEARCH_LIMIT + 1, // one extra tells us there are more
    select: {
      id: true,
      mrn: true,
      firstName: true,
      middleName: true,
      lastName: true,
      dateOfBirth: true,
      sex: true,
      city: true,
      state: true,
      encounters: { select: { arrivedAt: true }, orderBy: { arrivedAt: "desc" }, take: 1 },
    },
  });
  const patients = rows.slice(0, SEARCH_LIMIT).map(({ encounters, ...patient }) => ({
    ...patient,
    lastVisitAt: encounters.at(0)?.arrivedAt ?? null, // .at() is typed as possibly undefined
  }));

  // Log which kinds of criteria were used, never the search text itself (it is PHI).
  const used = [
    criteria.mrn && "mrn",
    criteria.accountNumber && "accountNumber",
    criteria.dateOfBirth && "dateOfBirth",
    criteria.names.length > 0 && "name",
  ].filter((value): value is string => Boolean(value));
  await auditUserAction(user, {
    action: "VIEW",
    entityType: "PatientSearch",
    details: { criteria: used, resultCount: patients.length },
  });

  return { patients, hasMore: rows.length > SEARCH_LIMIT };
}

export type PatientSearchRow = Awaited<ReturnType<typeof searchPatients>>["patients"][number];

/** Same DOB, same last name and same first initial: likely the same person. */
export async function findPossibleDuplicates(
  user: CurrentUser,
  person: { firstName: string; lastName: string; dateOfBirth: Date },
) {
  assertCan(user, { patient: ["create"] });
  const matches = await db.patient.findMany({
    where: {
      dateOfBirth: person.dateOfBirth,
      lastName: { equals: person.lastName, mode: "insensitive" },
      firstName: insensitive(person.firstName[0]),
    },
    select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true },
    take: 5,
  });
  if (matches.length > 0) {
    await auditUserAction(user, {
      action: "VIEW",
      entityType: "DuplicateCheck",
      details: { matchCount: matches.length, patientIds: matches.map((m) => m.id) },
    });
  }
  return matches;
}

export async function getPatientChart(user: CurrentUser, patientId: string) {
  assertCan(user, { patient: ["read"] });
  // Minimum necessary: each section loads only if the role may see it.
  const showCoverage = can(user.role, { coverage: ["read"] });
  const showEncounters = can(user.role, { encounter: ["read"] });

  const patient = await db.patient.findUnique({ where: { id: patientId } });
  if (!patient) return null;

  const [coverages, encounters] = await Promise.all([
    showCoverage
      ? db.coverage.findMany({
          where: { patientId },
          orderBy: [{ active: "desc" }, { priority: "asc" }, { effectiveFrom: "desc" }],
          include: {
            payer: { select: { name: true, type: true, ediPayerId: true } },
            eligibilityChecks: {
              orderBy: { checkedAt: "desc" },
              take: 1,
              include: { checkedBy: { select: { name: true } } },
            },
          },
        })
      : null,
    showEncounters
      ? db.encounter.findMany({
          where: { patientId },
          orderBy: { arrivedAt: "desc" },
          take: 50,
          select: {
            id: true,
            accountNumber: true,
            type: true,
            status: true,
            arrivedAt: true,
            dischargedAt: true,
            chiefComplaint: true,
            department: { select: { name: true } },
            attendingProvider: { select: { firstName: true, lastName: true, credential: true } },
          },
        })
      : null,
  ]);

  await auditUserAction(user, {
    action: "VIEW",
    entityType: "Patient",
    entityId: patientId,
    patientId,
    details: { sections: ["demographics", ...(coverages ? ["coverage"] : []), ...(encounters ? ["encounters"] : [])] },
  });

  return { patient, coverages, encounters };
}

export type PatientChart = NonNullable<Awaited<ReturnType<typeof getPatientChart>>>;
export type ChartCoverage = NonNullable<PatientChart["coverages"]>[number];

/** Short patient banner (name, MRN, DOB) for forms that act on one patient. */
export async function getPatientBanner(user: CurrentUser, patientId: string, purpose: string) {
  assertCan(user, { patient: ["read"] });
  const patient = await db.patient.findUnique({
    where: { id: patientId },
    select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true, sex: true },
  });
  if (patient) {
    await auditUserAction(user, { action: "VIEW", entityType: "Patient", entityId: patientId, patientId, details: { purpose } });
  }
  return patient;
}

export type PatientBanner = NonNullable<Awaited<ReturnType<typeof getPatientBanner>>>;

export async function getPatientForEdit(user: CurrentUser, patientId: string) {
  assertCan(user, { patient: ["update"] });
  const patient = await db.patient.findUnique({ where: { id: patientId } });
  if (patient) {
    await auditUserAction(user, { action: "VIEW", entityType: "Patient", entityId: patientId, patientId, details: { purpose: "edit" } });
  }
  return patient;
}

export async function getCoverageForEdit(user: CurrentUser, patientId: string, coverageId: string) {
  assertCan(user, { coverage: ["update"] });
  const coverage = await db.coverage.findFirst({ where: { id: coverageId, patientId } });
  if (coverage) {
    await auditUserAction(user, { action: "VIEW", entityType: "Coverage", entityId: coverageId, patientId, details: { purpose: "edit" } });
  }
  return coverage;
}
