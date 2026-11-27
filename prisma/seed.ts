// Seeds a fictional hospital: staff accounts (one per role), reference data,
// patients with insurance, and recent ED / outpatient encounters.
// Run: npm run db:seed   (or npm run db:reset to wipe and seed again)
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { faker } from "@faker-js/faker";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "../src/generated/prisma/client";
import type { Prisma } from "../src/generated/prisma/client";
import { hospitalToday } from "../src/lib/dates";
import { DEMO_USERS } from "../src/lib/demo";
import { npiFromBase } from "../src/lib/identifiers";
import { ROLE_NAMES } from "../src/lib/permissions";
import { seedBillingHistory } from "./seed-billing";
import {
  CHARGES,
  CLINIC_COMPLAINTS,
  CLINIC_PROFILE_OVERRIDES,
  CODING_PROFILES,
  PROFESSIONAL_CHARGES,
  PROFESSIONAL_FOR_FACILITY,
  PROFESSIONAL_ONLY_CODES,
  DEPARTMENTS,
  DIAGNOSES,
  EXTRA_PROCEDURE_CODES,
  ED_COMPLAINTS,
  FACILITY,
  PAYERS,
  PROVIDER_SPECIALTIES,
  REVENUE_CODES,
} from "./seed-data";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

faker.seed(2026); // same people every run
const PATIENT_COUNT = 150;
const ENCOUNTER_COUNT = 260;
const PATIENTS_IN_ED_NOW = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
const CITIES = ["Springfield", "Chatham", "Rochester", "Sherman", "Riverton", "Petersburg", "Auburn", "Decatur"];
const PLAN_NAMES = ["PPO Gold", "PPO Silver", "HMO Select", "EPO Plus", "HDHP Bronze"];

// ── helpers ──────────────────────────────────────────

const pick = <T>(items: readonly T[]) => faker.helpers.arrayElement(items);
const chance = (probability: number) => faker.number.float({ min: 0, max: 1 }) < probability;

/** Date-only value (stored as @db.Date). */
const dateOnly = (date: Date) => new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

const ageOn = (dob: Date, on: Date) => {
  const age = on.getUTCFullYear() - dob.getUTCFullYear();
  const hadBirthday =
    on.getUTCMonth() > dob.getUTCMonth() ||
    (on.getUTCMonth() === dob.getUTCMonth() && on.getUTCDate() >= dob.getUTCDate());
  return hadBirthday ? age : age - 1;
};

/** 555-0100 to 555-0199 is reserved for fiction, so these can never be real numbers. */
const fakePhone = () => `(217) 555-01${faker.string.numeric(2)}`;

const randomNpi = () => npiFromBase(`1${faker.string.numeric(8)}`);

/** Medicare Beneficiary Identifier in the official format (random, not a real person). */
function fakeMbi() {
  const letters = "ACDEFGHJKMNPQRTUVWXY".split("");
  const alnum = [...letters, ..."0123456789".split("")];
  const digit = () => faker.string.numeric(1);
  return [
    faker.string.numeric({ length: 1, exclude: ["0"] }),
    pick(letters),
    pick(alnum),
    digit(),
    pick(letters),
    pick(alnum),
    digit(),
    pick(letters),
    pick(letters),
    digit(),
    digit(),
  ].join("");
}

const commercialMemberId = () => `${faker.string.alpha({ length: 3, casing: "upper" })}${faker.string.numeric(9)}`;

// ── seed steps ───────────────────────────────────────

async function seedStaff() {
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set DEMO_PASSWORD (12+ characters) in .env first.");
  const hash = await hashPassword(password);

  for (const role of ROLE_NAMES) {
    const { name, email } = DEMO_USERS[role];
    const id = randomUUID();
    await db.user.create({
      data: {
        id,
        name,
        email,
        emailVerified: true,
        role,
        accounts: { create: { id: randomUUID(), accountId: id, providerId: "credential", password: hash } },
      },
    });
  }
}

async function seedReferenceData() {
  const facility = await db.facility.create({ data: { ...FACILITY, npi: randomNpi() } });

  const departments = await db.department.createManyAndReturn({
    data: DEPARTMENTS.map((d) => ({ ...d, facilityId: facility.id })),
  });
  const departmentId = Object.fromEntries(departments.map((d) => [d.code, d.id]));

  await db.revenueCode.createMany({ data: REVENUE_CODES.map(([code, description]) => ({ code, description })) });

  const procedureCodes = await db.procedureCode.createManyAndReturn({
    data: CHARGES.map((c) => ({ code: c.code, system: c.system, shortLabel: c.label })),
  });
  const procedureId = Object.fromEntries(procedureCodes.map((p) => [p.code, p.id]));


  await db.chargeMasterItem.createMany({
    data: CHARGES.map((c) => ({
      chargeCode: c.chargeCode,
      description: c.label,
      departmentId: departmentId[c.department],
      revenueCode: c.revenueCode,
      procedureCodeId: procedureId[c.code],
      unitPriceCents: Math.round(c.priceDollars * 100),
      // Jan 1 of last year, so every seeded visit (up to 60 days back) has a price.
      effectiveFrom: new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1)),
    })),
  });

  const payers = await db.payer.createManyAndReturn({
    data: PAYERS.map((p) => ({
      ...p,
      addressLine1: `PO Box ${faker.string.numeric(5)}`,
      city: pick(["Chicago", "Indianapolis", "St. Louis", "Milwaukee"]),
      state: "IL",
      zip: `606${faker.string.numeric(2)}`,
      phone: `(800) 555-01${faker.string.numeric(2)}`,
    })),
  });

  const provider = (spec: keyof typeof PROVIDER_SPECIALTIES, credential: "MD" | "DO" | "NP" | "PA") => ({
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    credential,
    npi: randomNpi(),
    ...PROVIDER_SPECIALTIES[spec],
  });
  const edProviders = await db.provider.createManyAndReturn({
    data: [
      provider("emergency", "MD"),
      provider("emergency", "MD"),
      provider("emergency", "DO"),
      provider("physicianAssistant", "PA"),
    ],
  });
  const clinicProviders = await db.provider.createManyAndReturn({
    data: [provider("family", "MD"), provider("internal", "MD"), provider("nursePractitioner", "NP")],
  });
  await db.provider.create({ data: provider("radiology", "MD") });

  return { facility, departmentId, payers, edProviders, clinicProviders };
}

async function seedPatients(payers: { id: string; type: string; name: string }[]) {
  const now = new Date();
  const payerOf = (name: string) => payers.find((p) => p.name === name)!;
  const medicare = payers.find((p) => p.type === "MEDICARE")!;
  const medicaid = payers.find((p) => p.type === "MEDICAID")!;
  const advantage = payers.find((p) => p.type === "MEDICARE_ADVANTAGE")!;
  const commercial = payers.filter((p) => p.type === "COMMERCIAL");
  const supplement = payerOf("Summit Mutual Insurance");

  // MRNs come from the patient_mrn_seq sequence (M1000001, M1000002, ...).
  const patientRows: Prisma.PatientCreateManyInput[] = Array.from({ length: PATIENT_COUNT }, () => {
    const sex = chance(0.01) ? "U" : chance(0.5) ? "F" : "M";
    const ageBand = faker.helpers.weightedArrayElement([
      { weight: 15, value: { min: 1, max: 17 } },
      { weight: 55, value: { min: 18, max: 64 } },
      { weight: 30, value: { min: 65, max: 94 } },
    ]);
    const firstName = faker.person.firstName(sex === "F" ? "female" : sex === "M" ? "male" : undefined);
    const lastName = faker.person.lastName();
    return {
      firstName,
      middleName: chance(0.4) ? faker.person.middleName() : null,
      lastName,
      dateOfBirth: dateOnly(faker.date.birthdate({ mode: "age", ...ageBand })),
      sex,
      ssnLast4: chance(0.7) ? faker.string.numeric(4) : null,
      phone: fakePhone(),
      email: chance(0.5) ? `${firstName}.${lastName}${faker.string.numeric(2)}@example.com`.toLowerCase() : null,
      addressLine1: faker.location.streetAddress(),
      addressLine2: chance(0.15) ? faker.location.secondaryAddress() : null,
      city: pick(CITIES),
      state: "IL",
      zip: `627${faker.string.numeric(2)}`,
    };
  });
  const patients = await db.patient.createManyAndReturn({ data: patientRows });

  const coverages: Prisma.CoverageCreateManyInput[] = [];
  for (const patient of patients) {
    const age = ageOn(patient.dateOfBirth, now);
    const effectiveFrom = dateOnly(faker.date.past({ years: 4 }));
    const self = {
      patientId: patient.id,
      subscriberRelationship: "SELF" as const,
      subscriberFirstName: patient.firstName,
      subscriberLastName: patient.lastName,
      subscriberDateOfBirth: patient.dateOfBirth,
      effectiveFrom,
    };
    const commercialPlan = () => ({
      payerId: pick(commercial).id,
      memberId: commercialMemberId(),
      groupNumber: `G${faker.string.numeric(6)}`,
      planName: pick(PLAN_NAMES),
    });

    if (age >= 65) {
      if (chance(0.8)) {
        coverages.push({ ...self, priority: "PRIMARY", payerId: medicare.id, memberId: fakeMbi(), planName: "Part B" });
        if (chance(0.4)) {
          coverages.push({ ...self, priority: "SECONDARY", payerId: supplement.id, memberId: commercialMemberId(), planName: "Medicare Supplement Plan G" });
        }
      } else {
        coverages.push({ ...self, priority: "PRIMARY", payerId: advantage.id, memberId: commercialMemberId(), planName: "HMO" });
      }
    } else if (age < 18) {
      if (chance(0.5)) {
        coverages.push({ ...self, priority: "PRIMARY", payerId: medicaid.id, memberId: faker.string.numeric(10) });
      } else if (chance(0.9)) {
        const parentDob = dateOnly(faker.date.birthdate({ mode: "age", min: age + 20, max: age + 45 }));
        coverages.push({
          ...self,
          ...commercialPlan(),
          priority: "PRIMARY",
          subscriberRelationship: "CHILD",
          subscriberFirstName: faker.person.firstName(),
          subscriberDateOfBirth: parentDob,
        });
      }
    } else {
      const roll = faker.number.float({ min: 0, max: 1 });
      if (roll < 0.6) {
        coverages.push({ ...self, ...commercialPlan(), priority: "PRIMARY" });
        if (chance(0.1)) {
          coverages.push({
            ...self,
            ...commercialPlan(),
            priority: "SECONDARY",
            subscriberRelationship: "SPOUSE",
            subscriberFirstName: faker.person.firstName(),
            subscriberDateOfBirth: dateOnly(faker.date.birthdate({ mode: "age", min: 20, max: 64 })),
          });
        }
      } else if (roll < 0.8) {
        coverages.push({ ...self, priority: "PRIMARY", payerId: medicaid.id, memberId: faker.string.numeric(10) });
      }
      // else: self-pay, no coverage
    }
  }
  await db.coverage.createMany({ data: coverages });

  return { patients, coverageCount: coverages.length };
}

async function seedEncounters(
  patients: { id: string }[],
  ref: Awaited<ReturnType<typeof seedReferenceData>>,
) {
  const now = Date.now();

  const draft = (inEdNow: boolean): Prisma.EncounterCreateManyInput => {
    const isEd = inEdNow || chance(0.65);
    const arrivedAt = inEdNow
      ? new Date(now - faker.number.int({ min: 10, max: 300 }) * 60_000)
      : new Date(now - faker.number.int({ min: 1 * DAY_MS, max: 60 * DAY_MS }));
    const minutes = isEd ? faker.number.int({ min: 90, max: 480 }) : faker.number.int({ min: 20, max: 60 });

    return {
      patientId: pick(patients).id,
      facilityId: ref.facility.id,
      departmentId: ref.departmentId[isEd ? "ED" : "CLIN"],
      attendingProviderId: pick(isEd ? ref.edProviders : ref.clinicProviders).id,
      type: isEd ? "EMERGENCY" : "OUTPATIENT",
      status: inEdNow ? "ARRIVED" : "DISCHARGED",
      arrivedAt,
      dischargedAt: inEdNow ? null : new Date(arrivedAt.getTime() + minutes * 60_000),
      chiefComplaint: pick(isEd ? ED_COMPLAINTS : CLINIC_COMPLAINTS),
      admissionTypeCode: isEd ? "1" : "3", // 1 emergency, 3 elective
      pointOfOriginCode: "1", // non-health care facility
      dischargeStatusCode: inEdNow
        ? null
        : isEd
          ? faker.helpers.weightedArrayElement([
              { weight: 90, value: "01" }, // home
              { weight: 5, value: "07" }, // left against medical advice
              { weight: 5, value: "02" }, // transferred to another hospital
            ])
          : "01",
    };
  };

  const drafts = [
    ...Array.from({ length: ENCOUNTER_COUNT - PATIENTS_IN_ED_NOW }, () => draft(false)),
    ...Array.from({ length: PATIENTS_IN_ED_NOW }, () => draft(true)),
  ].sort((a, b) => new Date(a.arrivedAt).getTime() - new Date(b.arrivedAt).getTime());

  // Inserted oldest first, so account numbers (encounter_account_seq) go up with
  // time, like a real registration system.
  await db.encounter.createMany({ data: drafts });
}

/** Code sets grow over time, so they are added on every run (existing codes are skipped). */
async function seedCodeSets() {
  const { count } = await db.diagnosisCode.createMany({
    data: DIAGNOSES.map(([code, description]) => ({ code, description })),
    skipDuplicates: true,
  });
  const procedures = await db.procedureCode.createMany({
    data: EXTRA_PROCEDURE_CODES.map((c) => ({ code: c.code, system: c.system, shortLabel: c.label })),
    skipDuplicates: true,
  });
  return count + procedures.count;
}

/**
 * Charges "dropped" by department systems for each visit, and finished coding for
 * most visits discharged more than 3 days ago. Recent and some older visits stay
 * in the coding queue, like a real backlog (DNFB).
 */
async function seedChargesAndCoding() {
  faker.seed(3030);
  const coder = await db.user.findFirstOrThrow({ where: { role: "coder" }, select: { id: true } });
  const cdm = await db.chargeMasterItem.findMany({ include: { procedureCode: { select: { code: true } } } });
  const diagnosisIds = new Map((await db.diagnosisCode.findMany({ select: { id: true, code: true } })).map((d) => [d.code, d.id]));
  const encounters = await db.encounter.findMany({
    where: { status: { in: ["ARRIVED", "DISCHARGED"] } },
    select: { id: true, type: true, status: true, arrivedAt: true, dischargedAt: true, chiefComplaint: true },
    orderBy: { arrivedAt: "asc" },
  });

  const priceOn = (chargeCode: string, day: Date) => {
    const item = cdm.find(
      (row) => row.chargeCode === chargeCode && row.effectiveFrom <= day && (!row.effectiveTo || row.effectiveTo >= day),
    );
    if (!item) throw new Error(`No CDM price for ${chargeCode} on ${day.toISOString().slice(0, 10)}`);
    return item;
  };

  const now = Date.now();
  const charges: Prisma.ChargeCreateManyInput[] = [];
  const diagnoses: Prisma.EncounterDiagnosisCreateManyInput[] = [];
  const coded: { id: string; codedAt: Date }[] = [];

  for (const encounter of encounters) {
    const complaint = encounter.chiefComplaint ?? "";
    const profile = (encounter.type === "OUTPATIENT" ? CLINIC_PROFILE_OVERRIDES[complaint] : undefined) ?? CODING_PROFILES[complaint];
    if (!profile) continue;
    const serviceDate = hospitalToday(encounter.arrivedAt);
    const stillInDepartment = encounter.status === "ARRIVED";

    for (const [chargeCode, quantity, modifiers = []] of profile.charges) {
      // The ED level and procedures are charged at discharge; labs and imaging drop right away.
      if (stillInDepartment && /^(ED-|CLN-)/.test(chargeCode)) continue;
      const item = priceOn(chargeCode, serviceDate);
      charges.push({
        encounterId: encounter.id,
        chargeMasterItemId: item.id,
        serviceDate,
        quantity,
        unitPriceCents: item.unitPriceCents,
        totalCents: quantity * item.unitPriceCents,
        revenueCode: item.revenueCode,
        procedureCode: item.procedureCode?.code ?? null,
        modifiers,
        source: "INTERFACE",
        postedAt: new Date(Math.min(now, encounter.arrivedAt.getTime() + faker.number.int({ min: 20, max: 180 }) * 60_000)),
      });
    }

    const dischargedDaysAgo = encounter.dischargedAt ? (now - encounter.dischargedAt.getTime()) / DAY_MS : 0;
    if (encounter.status === "DISCHARGED" && dischargedDaysAgo > 3 && chance(0.85)) {
      const codedAt = new Date(encounter.dischargedAt!.getTime() + faker.number.int({ min: 1, max: 3 }) * DAY_MS);
      pick(profile.diagnoses).forEach((code, index) => {
        const diagnosisCodeId = diagnosisIds.get(code);
        if (!diagnosisCodeId) throw new Error(`Diagnosis code ${code} is not seeded`);
        diagnoses.push({ encounterId: encounter.id, diagnosisCodeId, sequence: index + 1, addedById: coder.id, addedAt: codedAt });
      });
      coded.push({ id: encounter.id, codedAt });
    }
  }

  // All or nothing: main() only runs this when there are no charges yet, so a half-finished
  // run would leave charges with no coded visits forever. ~200 updates take several seconds
  // from a CI runner to a cloud database, so allow more than Prisma's 5-second default.
  await db.$transaction(
    async (tx) => {
      await tx.charge.createMany({ data: charges });
      await tx.encounterDiagnosis.createMany({ data: diagnoses });
      for (const { id, codedAt } of coded) {
        await tx.encounter.update({ where: { id }, data: { status: "CODED", codedAt, codedById: coder.id } });
      }
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
  return { charges: charges.length, diagnoses: diagnoses.length, coded: coded.length };
}

/** Adds any professional fee schedule items that don't exist yet. */
async function seedProfessionalFeeSchedule() {
  await db.procedureCode.createMany({
    data: PROFESSIONAL_ONLY_CODES.map((c) => ({ code: c.code, system: c.system, shortLabel: c.label })),
    skipDuplicates: true,
  });
  const existing = new Set((await db.chargeMasterItem.findMany({ select: { chargeCode: true } })).map((r) => r.chargeCode));
  const missing = PROFESSIONAL_CHARGES.filter((item) => !existing.has(item.chargeCode));
  if (missing.length === 0) return 0;

  const departmentId = Object.fromEntries((await db.department.findMany({ select: { id: true, code: true } })).map((d) => [d.code, d.id]));
  const procedureId = Object.fromEntries((await db.procedureCode.findMany({ select: { id: true, code: true } })).map((p) => [p.code, p.id]));
  await db.chargeMasterItem.createMany({
    data: missing.map((item) => ({
      chargeCode: item.chargeCode,
      description: item.label,
      chargeType: "PROFESSIONAL" as const,
      departmentId: departmentId[item.department],
      revenueCode: null,
      procedureCodeId: procedureId[item.code],
      unitPriceCents: Math.round(item.priceDollars * 100),
      effectiveFrom: new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1)),
    })),
  });
  return missing.length;
}

/**
 * The doctors' side of each seeded visit: for every facility E/M, procedure, imaging
 * study or ECG, the matching professional charge, rendered by the attending doctor
 * or (for imaging reads) the radiologist. Runs once.
 */
async function seedProfessionalCharges() {
  const radiologist = await db.provider.findFirstOrThrow({ where: { specialty: "Diagnostic Radiology" }, select: { id: true } });
  const cdm = await db.chargeMasterItem.findMany({
    where: { chargeType: "PROFESSIONAL" },
    include: { procedureCode: { select: { code: true } } },
  });
  const encounters = await db.encounter.findMany({
    where: { status: { in: ["DISCHARGED", "CODED"] }, charges: { some: { source: "INTERFACE" } } },
    select: {
      id: true,
      attendingProviderId: true,
      charges: {
        where: { source: "INTERFACE", chargeType: "FACILITY" },
        select: { serviceDate: true, postedAt: true, chargeMasterItem: { select: { chargeCode: true } } },
      },
    },
  });

  const lines: Prisma.ChargeCreateManyInput[] = [];
  for (const encounter of encounters) {
    const facilityCodes = encounter.charges.map((c) => c.chargeMasterItem.chargeCode);
    // NCCI: an E/M billed with a procedure on the same day needs modifier 25.
    const hasProcedure = facilityCodes.some((code) => code === "ED-REPAIR" || code === "ED-SPLINT");

    for (const charge of encounter.charges) {
      const mapping = PROFESSIONAL_FOR_FACILITY[charge.chargeMasterItem.chargeCode];
      if (!mapping) continue;
      const item = cdm.find(
        (row) =>
          row.chargeCode === mapping.chargeCode &&
          row.effectiveFrom <= charge.serviceDate &&
          (!row.effectiveTo || row.effectiveTo >= charge.serviceDate),
      );
      if (!item) throw new Error(`No professional price for ${mapping.chargeCode}`);
      const isEm = /^PRO-(ED\d|CLN-)/.test(mapping.chargeCode);
      lines.push({
        encounterId: encounter.id,
        chargeMasterItemId: item.id,
        serviceDate: charge.serviceDate,
        quantity: 1,
        unitPriceCents: item.unitPriceCents,
        totalCents: item.unitPriceCents,
        chargeType: "PROFESSIONAL",
        revenueCode: null,
        renderingProviderId: mapping.renderedBy === "radiologist" ? radiologist.id : encounter.attendingProviderId,
        procedureCode: item.procedureCode?.code ?? null,
        modifiers: [...(mapping.modifiers ?? []), ...(isEm && hasProcedure ? ["25"] : [])],
        source: "INTERFACE",
        postedAt: new Date(charge.postedAt.getTime() + 30 * 60_000),
      });
    }
  }
  await db.charge.createMany({ data: lines });
  return lines.length;
}

async function main() {
  if (await db.facility.count()) {
    console.log("Base data already exists (run `npm run db:reset` to start over). Adding anything new.");
  } else {
    await seedStaff();
    const ref = await seedReferenceData();
    const { patients, coverageCount } = await seedPatients(ref.payers);
    await seedEncounters(patients, ref);
    console.table({
      staff: ROLE_NAMES.length,
      payers: ref.payers.length,
      "charge master items": CHARGES.length,
      patients: patients.length,
      coverages: coverageCount,
      encounters: ENCOUNTER_COUNT,
    });
  }

  const newCodes = await seedCodeSets();
  const coding = (await db.charge.count()) === 0 ? await seedChargesAndCoding() : null;
  const newProfessionalItems = await seedProfessionalFeeSchedule();
  const professionalLines =
    (await db.charge.count({ where: { chargeType: "PROFESSIONAL" } })) === 0 ? await seedProfessionalCharges() : null;
  console.table({
    "new diagnosis codes": newCodes,
    "charge lines": coding?.charges ?? "already seeded",
    "diagnosis lines": coding?.diagnoses ?? "already seeded",
    "encounters coded": coding?.coded ?? "already seeded",
    "new professional fee items": newProfessionalItems,
    "professional charge lines": professionalLines ?? "already seeded",
  });

  const history = await seedBillingHistory(db);
  console.table(
    history
      ? {
          "visits billed (history)": history.encounters,
          "claims built": history.claims,
          "held back by the scrubber": history.heldBack,
          "self-pay visits": history.selfPay,
          "835 files": history.remittances,
          "write-offs": history.writeOffs,
          statements: history.statements,
          "patient payments": history.payments,
        }
      : { "billing history": "already seeded" },
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
