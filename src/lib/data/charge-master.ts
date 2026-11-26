// Charge description master (CDM). Prices, not patient data, so reads aren't audited;
// price changes are (see the admin action).
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { hospitalToday } from "../dates";
import { db } from "../db";
import { assertCan, type CurrentUser } from "../session";

export async function listChargeMaster(user: CurrentUser, filters: { department: string | null; q: string | null }) {
  assertCan(user, { chargeMaster: ["read"] });
  const q = filters.q?.trim();
  const where: Prisma.ChargeMasterItemWhereInput = {
    ...(filters.department ? { department: { code: filters.department } } : {}),
    ...(q
      ? {
          OR: [
            { chargeCode: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
            { procedureCode: { code: { startsWith: q.toUpperCase() } } },
          ],
        }
      : {}),
  };

  const [rows, departments] = await Promise.all([
    db.chargeMasterItem.findMany({
      where,
      orderBy: [{ chargeCode: "asc" }, { effectiveFrom: "desc" }],
      select: {
        id: true,
        chargeCode: true,
        description: true,
        chargeType: true,
        unitPriceCents: true,
        effectiveFrom: true,
        effectiveTo: true,
        revenueCode: true,
        department: { select: { code: true, name: true } },
        procedureCode: { select: { code: true, system: true } },
      },
    }),
    db.department.findMany({ where: { chargeItems: { some: {} } }, orderBy: { name: "asc" }, select: { code: true, name: true } }),
  ]);

  // One entry per charge code: today's price, any scheduled price, and the full history.
  const today = hospitalToday();
  const items = Map.groupBy(rows, (row) => row.chargeCode);
  const entries = [...items.values()].map((history) => {
    const current = history.find((r) => r.effectiveFrom <= today && (!r.effectiveTo || r.effectiveTo >= today)) ?? null;
    const upcoming = history.find((r) => r.effectiveFrom > today) ?? null;
    const latest = history[0];
    return {
      chargeCode: latest.chargeCode,
      description: latest.description,
      chargeType: latest.chargeType,
      department: latest.department,
      revenueCode: latest.revenueCode,
      procedureCode: latest.procedureCode,
      current,
      upcoming,
      history,
    };
  });
  return { entries, departments };
}

export type ChargeMasterEntry = Awaited<ReturnType<typeof listChargeMaster>>["entries"][number];
