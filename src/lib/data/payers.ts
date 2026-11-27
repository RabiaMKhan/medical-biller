// Payer setup for the System Admin (UC-20). Reference data, no patient information.
import "server-only";
import { db } from "../db";
import { assertCan, type CurrentUser } from "../session";

export async function listPayersForAdmin(user: CurrentUser) {
  assertCan(user, { payer: ["read"] });
  const payers = await db.payer.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      ediPayerId: true,
      type: true,
      phone: true,
      timelyFilingDays: true,
      requiresPriorAuth: true,
      active: true,
      updatedAt: true,
      _count: { select: { coverages: { where: { active: true } } } },
    },
  });
  return payers.map(({ _count, ...p }) => ({ ...p, activeCoverages: _count.coverages }));
}
