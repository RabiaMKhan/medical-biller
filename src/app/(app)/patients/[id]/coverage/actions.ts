"use server";
import { randomInt } from "node:crypto";
import { refresh } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { actionError, invalidInput, type ActionError, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import { ELIGIBILITY_STATUS_LABELS, PRIORITY_LABELS } from "@/lib/codes";
import { hospitalToday } from "@/lib/dates";
import { db } from "@/lib/db";
import { mockEligibilityResponse } from "@/lib/eligibility";
import { requirePermission } from "@/lib/session";
import {
  coverageSchema,
  eligibilitySchema,
  endCoverageSchema,
  memberIdProblem,
  type CoverageValues,
} from "@/lib/validation/coverage";
import { recordId } from "@/lib/validation/fields";

const patientIdSchema = recordId("Patient not found");
const coverageIdSchema = recordId("Coverage not found");

/** The partial unique index coverage_one_active_per_priority rejected the write. */
function isActivePriorityConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function priorityConflict(priority: CoverageValues["priority"]): ActionError {
  const label = PRIORITY_LABELS[priority].toLowerCase();
  return actionError(`This patient already has an active ${label} coverage. End it first, or choose another billing order.`, {
    priority: [`Already has an active ${label} coverage`],
  });
}

/** Coverage that ended before today is no longer the one on file. */
const isCurrent = (effectiveTo: Date | null) => effectiveTo === null || effectiveTo >= hospitalToday();

/** Validates the form and the payer, and fills subscriber details for SELF. */
async function prepareCoverage(patientId: string, input: unknown) {
  const parsed = coverageSchema.safeParse(input);
  if (!parsed.success) return { error: invalidInput(parsed.error) };
  const values = parsed.data;

  const [patient, payer] = await Promise.all([
    db.patient.findUnique({ where: { id: patientId }, select: { firstName: true, lastName: true, dateOfBirth: true } }),
    db.payer.findUnique({ where: { id: values.payerId }, select: { type: true, active: true } }),
  ]);
  if (!patient) return { error: actionError("Patient not found.") };
  if (!payer?.active) return { error: actionError("Check the highlighted fields.", { payerId: ["Choose an active payer"] }) };

  const memberIdError = memberIdProblem(payer.type, values.memberId);
  if (memberIdError) return { error: actionError("Check the highlighted fields.", { memberId: [memberIdError] }) };

  const self = values.subscriberRelationship === "SELF";
  const data = {
    payerId: values.payerId,
    priority: values.priority,
    memberId: values.memberId.replaceAll("-", ""),
    groupNumber: values.groupNumber,
    planName: values.planName,
    subscriberRelationship: values.subscriberRelationship,
    subscriberFirstName: self ? patient.firstName : values.subscriberFirstName!,
    subscriberLastName: self ? patient.lastName : values.subscriberLastName!,
    subscriberDateOfBirth: self ? patient.dateOfBirth : values.subscriberDateOfBirth!,
    effectiveFrom: values.effectiveFrom,
    effectiveTo: values.effectiveTo,
    active: isCurrent(values.effectiveTo),
  };
  return { data };
}

export async function addCoverageAction(patientId: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ coverage: ["create"] });
  const id = patientIdSchema.safeParse(patientId);
  if (!id.success) return actionError("Patient not found.");

  const prepared = await prepareCoverage(id.data, input);
  if (prepared.error) return prepared.error;
  const data = prepared.data;

  try {
    await db.$transaction(async (tx) => {
      const coverage = await tx.coverage.create({ data: { ...data, patientId: id.data }, select: { id: true } });
      await auditUserAction(
        user,
        { action: "CREATE", entityType: "Coverage", entityId: coverage.id, patientId: id.data, details: { priority: data.priority } },
        tx,
      );
    });
  } catch (error) {
    if (isActivePriorityConflict(error)) return priorityConflict(data.priority);
    throw error;
  }
  return { ok: true, data: null };
}

export async function updateCoverageAction(patientId: unknown, coverageId: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ coverage: ["update"] });
  const pid = patientIdSchema.safeParse(patientId);
  const cid = coverageIdSchema.safeParse(coverageId);
  if (!pid.success || !cid.success) return actionError("Coverage not found.");

  const prepared = await prepareCoverage(pid.data, input);
  if (prepared.error) return prepared.error;
  const data = prepared.data;

  try {
    const outcome = await db.$transaction(async (tx) => {
      const before = await tx.coverage.findFirst({ where: { id: cid.data, patientId: pid.data } });
      if (!before) return "not_found" as const;
      const changedFields = (Object.keys(data) as (keyof typeof data)[]).filter((field) => {
        const [a, b] = [before[field], data[field]];
        return a instanceof Date && b instanceof Date ? a.getTime() !== b.getTime() : a !== b;
      });
      await tx.coverage.update({ where: { id: cid.data }, data });
      await auditUserAction(
        user,
        { action: "UPDATE", entityType: "Coverage", entityId: cid.data, patientId: pid.data, details: { changedFields } },
        tx,
      );
      return "updated" as const;
    });
    if (outcome === "not_found") return actionError("Coverage not found.");
  } catch (error) {
    if (isActivePriorityConflict(error)) return priorityConflict(data.priority);
    throw error;
  }
  return { ok: true, data: null };
}

export async function endCoverageAction(patientId: unknown, coverageId: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ coverage: ["update"] });
  const pid = patientIdSchema.safeParse(patientId);
  const cid = coverageIdSchema.safeParse(coverageId);
  if (!pid.success || !cid.success) return actionError("Coverage not found.");
  const parsed = endCoverageSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const { effectiveTo } = parsed.data;

  const coverage = await db.coverage.findFirst({
    where: { id: cid.data, patientId: pid.data },
    select: { effectiveFrom: true, active: true },
  });
  if (!coverage) return actionError("Coverage not found.");
  if (!coverage.active) return actionError("This coverage has already ended.");
  if (effectiveTo < coverage.effectiveFrom) {
    return actionError("Check the highlighted fields.", { effectiveTo: ["Must be on or after the coverage start date"] });
  }

  await db.$transaction(async (tx) => {
    await tx.coverage.update({ where: { id: cid.data }, data: { effectiveTo, active: false } });
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Coverage", entityId: cid.data, patientId: pid.data, details: { changedFields: ["effectiveTo", "active"] } },
      tx,
    );
  });
  refresh();
  return { ok: true, data: null };
}

/** UC-04: send a (mock) 270 inquiry and store the 271 answer. */
export async function checkEligibilityAction(
  patientId: unknown,
  coverageId: unknown,
  input: unknown,
): Promise<ActionResult<{ status: string; message: string }>> {
  const user = await requirePermission({ coverage: ["verify"] });
  const pid = patientIdSchema.safeParse(patientId);
  const cid = coverageIdSchema.safeParse(coverageId);
  if (!pid.success || !cid.success) return actionError("Coverage not found.");
  const parsed = eligibilitySchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);

  const coverage = await db.coverage.findFirst({
    where: { id: cid.data, patientId: pid.data },
    include: { payer: { select: { type: true } } },
  });
  if (!coverage) return actionError("Coverage not found.");

  const response = mockEligibilityResponse({
    payerType: coverage.payer.type,
    memberId: coverage.memberId,
    planName: coverage.planName,
    coverageActive: coverage.active,
    effectiveFrom: coverage.effectiveFrom,
    effectiveTo: coverage.effectiveTo,
    serviceDate: parsed.data.serviceDate,
    serviceTypeCode: parsed.data.serviceTypeCode,
  });
  // TRN02 trace number: in real EDI it ties the 271 reply back to this 270 request.
  const traceNumber = `${Date.now()}${String(randomInt(1000)).padStart(3, "0")}`;

  await db.$transaction(async (tx) => {
    const check = await tx.eligibilityCheck.create({
      data: {
        ...response,
        coverageId: cid.data,
        checkedById: user.id,
        serviceDate: parsed.data.serviceDate,
        serviceTypeCode: parsed.data.serviceTypeCode,
        traceNumber,
      },
      select: { id: true },
    });
    await auditUserAction(
      user,
      { action: "CREATE", entityType: "EligibilityCheck", entityId: check.id, patientId: pid.data, details: { coverageId: cid.data, status: response.status } },
      tx,
    );
  });
  refresh();
  return { ok: true, data: { status: ELIGIBILITY_STATUS_LABELS[response.status], message: response.message } };
}
