// GET /statements/:id/pdf → the patient statement as it was on its statement date.
import { auditUserAction } from "@/lib/audit";
import { getStatementForPdf } from "@/lib/data/patient-billing";
import { renderStatement } from "@/lib/patient-billing/statement-pdf";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

export async function GET(_request: Request, context: RouteContext<"/statements/[id]/pdf">) {
  const user = await requirePermission({ payment: ["read"] });
  const id = recordId("").safeParse((await context.params).id);
  if (!id.success) return new Response("Not found", { status: 404 });
  const statement = await getStatementForPdf(user, id.data);
  if (!statement) return new Response("Not found", { status: 404 });

  // A statement shows PHI and is mailed to the patient: an EXPORT.
  await auditUserAction(user, { action: "EXPORT", entityType: "PatientStatement", entityId: statement.id, patientId: statement.patientId, details: { format: "PDF" } });

  const bytes = await renderStatement(statement.document);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${statement.statementNumber}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
