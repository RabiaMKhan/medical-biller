// GET /claims/:id/pdf → the UB-04 or CMS-1500 for one claim.
// Generated on request (never stored or cached) and logged as an EXPORT of PHI.
import { auditUserAction } from "@/lib/audit";
import { renderClaimPdf } from "@/lib/claims/pdf";
import { loadClaimDocument } from "@/lib/claims/service";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

export async function GET(_request: Request, context: RouteContext<"/claims/[id]/pdf">) {
  const user = await requirePermission({ claim: ["read"] });
  const id = recordId("").safeParse((await context.params).id);
  if (!id.success) return new Response("Not found", { status: 404 });

  const [document, owner] = await Promise.all([
    loadClaimDocument(id.data),
    db.claim.findUnique({ where: { id: id.data }, select: { encounter: { select: { patientId: true } } } }),
  ]);
  if (!document || !owner) return new Response("Not found", { status: 404 });

  const pdf = await renderClaimPdf(document);
  await auditUserAction(user, {
    action: "EXPORT",
    entityType: "Claim",
    entityId: id.data,
    patientId: owner.encounter.patientId,
    details: { format: document.type === "INSTITUTIONAL" ? "UB-04 PDF" : "CMS-1500 PDF" },
  });

  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      // The claim number isn't PHI, so it is safe in the file name.
      "Content-Disposition": `inline; filename="${document.claimNumber}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
