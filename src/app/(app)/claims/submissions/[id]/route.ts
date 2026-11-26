// GET /claims/submissions/:id → the X12 837 file exactly as it was sent.
import { auditUserAction } from "@/lib/audit";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

export async function GET(_request: Request, context: RouteContext<"/claims/submissions/[id]">) {
  const user = await requirePermission({ claim: ["read"] });
  const id = recordId("").safeParse((await context.params).id);
  if (!id.success) return new Response("Not found", { status: 404 });

  const submission = await db.claimSubmission.findUnique({
    where: { id: id.data },
    select: { fileName: true, content: true, claims: { select: { id: true } } },
  });
  if (!submission) return new Response("Not found", { status: 404 });

  // The file holds PHI for every patient in it, so the export is logged with the claim IDs.
  await auditUserAction(user, {
    action: "EXPORT",
    entityType: "ClaimSubmission",
    entityId: id.data,
    details: { format: "X12 837", claimIds: submission.claims.map((c) => c.id) },
  });

  return new Response(submission.content, {
    headers: {
      "Content-Type": "text/plain; charset=us-ascii",
      "Content-Disposition": `attachment; filename="${submission.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
