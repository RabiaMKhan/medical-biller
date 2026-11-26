// GET /payments/:id/file → the X12 835 exactly as it was received.
import { auditUserAction } from "@/lib/audit";
import { getRemittanceFile } from "@/lib/data/payments";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

export async function GET(_request: Request, context: RouteContext<"/payments/[id]/file">) {
  const user = await requirePermission({ payment: ["read"] });
  const id = recordId("").safeParse((await context.params).id);
  if (!id.success) return new Response("Not found", { status: 404 });

  const remittance = await getRemittanceFile(user, id.data);
  if (!remittance) return new Response("Not found", { status: 404 });

  // The file holds PHI for every patient in it, so the export is logged with the claim IDs.
  await auditUserAction(user, {
    action: "EXPORT",
    entityType: "Remittance",
    entityId: remittance.id,
    details: { format: "X12 835", claimIds: remittance.claims.map((c) => c.claimId).filter(Boolean) },
  });

  // Uploaded file names come from users: keep only safe characters for the header.
  const fileName = remittance.fileName.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100) || "remittance.835";
  return new Response(remittance.content, {
    headers: {
      "Content-Type": "text/plain; charset=us-ascii",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
