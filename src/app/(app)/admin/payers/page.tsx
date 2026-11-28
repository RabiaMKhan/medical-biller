import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PAYER_TYPE_LABELS } from "@/lib/codes";
import { listPayersForAdmin } from "@/lib/data/payers";
import { formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { EditPayerButton } from "./payer-controls";

export const metadata: Metadata = { title: "Payers" };

export default async function PayersPage() {
  const user = await requirePermission({ payer: ["read"] });
  const payers = await listPayersForAdmin(user);
  const canEdit = can(user.role, { payer: ["update"] });

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payers</h1>
        <p className="text-sm text-muted-foreground">Insurance companies the hospital bills, with the rules the claim scrubber checks.</p>
      </div>
      <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Payer</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Payer ID (837)</TableHead>
              <TableHead className="text-right">Timely filing</TableHead>
              <TableHead>Prior auth</TableHead>
              <TableHead className="text-right">Active coverages</TableHead>
              <TableHead>Status</TableHead>
              {canEdit && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {payers.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">
                  {p.name}
                  <span className="block text-xs font-normal text-muted-foreground">Updated {formatDateTime(p.updatedAt)}</span>
                </TableCell>
                <TableCell>{PAYER_TYPE_LABELS[p.type]}</TableCell>
                <TableCell className="font-mono text-xs">{p.ediPayerId}</TableCell>
                <TableCell className="text-right tabular-nums">{p.timelyFilingDays} days</TableCell>
                <TableCell>{p.requiresPriorAuth ? "CT / MRI, not ED" : "No"}</TableCell>
                <TableCell className="text-right tabular-nums">{p.activeCoverages}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="font-normal">
                    {p.active ? "Active" : "Inactive"}
                  </Badge>
                </TableCell>
                {canEdit && (
                  <TableCell className="text-right">
                    <EditPayerButton payer={p} />
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
