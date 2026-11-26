// Reference data for registration forms. No patient data here, so no audit rows.
import "server-only";
import { db } from "../db";

export function listActivePayers() {
  return db.payer.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, type: true },
  });
}

export function listRegistrationDepartments() {
  return db.department.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    select: { id: true, code: true, name: true },
  });
}

export function listActiveProviders() {
  return db.provider.findMany({
    where: { active: true },
    orderBy: [{ specialty: "asc" }, { lastName: "asc" }],
    select: { id: true, firstName: true, lastName: true, credential: true, specialty: true },
  });
}

export type PayerOption = Awaited<ReturnType<typeof listActivePayers>>[number];
export type DepartmentOption = Awaited<ReturnType<typeof listRegistrationDepartments>>[number];
export type ProviderOption = Awaited<ReturnType<typeof listActiveProviders>>[number];
