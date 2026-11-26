// Everything needed to print or transmit one claim. Built from the database by the
// data layer, then turned into an X12 837 (x12/837.ts) or a PDF form (claims/pdf.ts).
import type {
  AdministrativeSex,
  ClaimType,
  EncounterType,
  PayerType,
  SubscriberRelationship,
} from "@/generated/prisma/enums";

export type Address = { line1: string; line2: string | null; city: string; state: string; zip: string };

export type Person = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: Date;
  sex: AdministrativeSex;
  address: Address;
};

export type ClaimDocument = {
  claimNumber: string;
  type: ClaimType;
  encounterType: EncounterType;
  accountNumber: string;
  frequencyCode: string;
  originalReference: string | null; // frequency 7: payer's claim number of the original (REF*F8)
  billTypeCode: string | null;
  placeOfServiceCode: string | null;
  statementFrom: Date;
  statementTo: Date;
  arrivedAt: Date;
  admissionTypeCode: string;
  pointOfOriginCode: string;
  dischargeStatusCode: string | null;
  totalChargeCents: number;
  diagnosisCodes: string[];
  priorAuthNumber: string | null;
  facility: { name: string; npi: string; taxId: string; taxonomyCode: string; phone: string; address: Address };
  patient: Person & { mrn: string };
  subscriber: {
    relationship: SubscriberRelationship;
    firstName: string;
    lastName: string;
    dateOfBirth: Date;
    memberId: string;
    groupNumber: string | null;
    planName: string | null;
  };
  payer: { name: string; ediPayerId: string; type: PayerType; address: Address };
  attending: { firstName: string; lastName: string; credential: string; npi: string };
  rendering: { firstName: string; lastName: string; credential: string; npi: string; taxonomyCode: string } | null;
  lines: {
    lineNumber: number;
    revenueCode: string | null;
    description: string;
    procedureCode: string | null;
    modifiers: string[];
    serviceDate: Date;
    units: number;
    chargeCents: number;
    diagnosisPointers: number[];
  }[];
};
