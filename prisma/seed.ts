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
import { DEMO_USERS } from "../src/lib/demo";
import { npiFromBase } from "../src/lib/identifiers";
import { ROLE_NAMES } from "../src/lib/permissions";
import {
  CHARGES,
  CLINIC_COMPLAINTS,
  DEPARTMENTS,
  DIAGNOSES,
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

  await db.diagnosisCode.createMany({ data: DIAGNOSES.map(([code, description]) => ({ code, description })) });

  await db.chargeMasterItem.createMany({
    data: CHARGES.map((c) => ({
      chargeCode: c.chargeCode,
      description: c.label,
      departmentId: departmentId[c.department],
      revenueCode: c.revenueCode,
      procedureCodeId: procedureId[c.code],
      unitPriceCents: Math.round(c.priceDollars * 100),
      effectiveFrom: new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)),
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

  const patientRows: Prisma.PatientCreateManyInput[] = Array.from({ length: PATIENT_COUNT }, (_, i) => {
    const sex = chance(0.01) ? "U" : chance(0.5) ? "F" : "M";
    const ageBand = faker.helpers.weightedArrayElement([
      { weight: 15, value: { min: 1, max: 17 } },
      { weight: 55, value: { min: 18, max: 64 } },
      { weight: 30, value: { min: 65, max: 94 } },
    ]);
    const firstName = faker.person.firstName(sex === "F" ? "female" : sex === "M" ? "male" : undefined);
    const lastName = faker.person.lastName();
    return {
      mrn: `M${1_000_001 + i}`,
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

  type Draft = Omit<Prisma.EncounterCreateManyInput, "accountNumber">;
  const draft = (inEdNow: boolean): Draft => {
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

  // Account numbers go up with time, like a real registration system.
  await db.encounter.createMany({
    data: drafts.map((d, i) => ({ ...d, accountNumber: String(4_000_000_001 + i) })),
  });
}

async function main() {
  if (await db.facility.count()) {
    console.log("Database already has data. Run `npm run db:reset` to wipe it and seed again.");
    return;
  }

  await seedStaff();
  const ref = await seedReferenceData();
  const { patients, coverageCount } = await seedPatients(ref.payers);
  await seedEncounters(patients, ref);

  console.table({
    staff: ROLE_NAMES.length,
    payers: ref.payers.length,
    "charge master items": CHARGES.length,
    "diagnosis codes": DIAGNOSES.length,
    patients: patients.length,
    coverages: coverageCount,
    encounters: ENCOUNTER_COUNT,
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
