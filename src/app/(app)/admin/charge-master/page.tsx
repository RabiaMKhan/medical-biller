import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listChargeMaster } from "@/lib/data/charge-master";
import { addDays, hospitalToday, toDateInput } from "@/lib/dates";
import { formatDateOnly } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { PriceChangeButton } from "./price-change-button";

export const metadata: Metadata = { title: "Charge master" };

const filtersSchema = z.object({
  department: z.string().regex(/^[A-Z]{2,6}$/).nullable().catch(null),
  q: z.string().trim().max(40).nullable().catch(null),
});

export default async function ChargeMasterPage({ searchParams }: PageProps<"/admin/charge-master">) {
  const user = await requirePermission({ chargeMaster: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ department: raw.department ?? null, q: raw.q || null });
  const { entries, departments } = await listChargeMaster(user, filters);
  const canEdit = can(user.role, { chargeMaster: ["update"] });
  const earliestDate = toDateInput(addDays(hospitalToday(), 1));

  const href = (department: string | null) => {
    const params = new URLSearchParams();
    if (department) params.set("department", department);
    if (filters.q) params.set("q", filters.q);
    const query = params.toString();
    return query ? `/admin/charge-master?${query}` : "/admin/charge-master";
  };

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Charge master</h1>
        <p className="text-sm text-muted-foreground">
          The hospital&apos;s price list (CDM). Prices are never overwritten: a change is scheduled from a future date and the
          old price stays on record.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Department" className="flex flex-wrap gap-1 text-sm">
          {[{ code: null, name: "All departments" }, ...departments].map((d) => (
            <Link
              key={d.code ?? "all"}
              href={href(d.code)}
              prefetch={false}
              aria-current={filters.department === d.code ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1",
                filters.department === d.code ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {d.name}
            </Link>
          ))}
        </nav>
        <form action="/admin/charge-master" className="flex gap-2" role="search">
          {filters.department && <input type="hidden" name="department" value={filters.department} />}
          <label htmlFor="cdm-search" className="sr-only">
            Search the charge master
          </label>
          <Input id="cdm-search" name="q" defaultValue={filters.q ?? ""} placeholder="Code, CPT or description" className="w-56" />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
      </div>

      <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Charge code</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Rev code</TableHead>
              <TableHead>CPT/HCPCS</TableHead>
              <TableHead className="text-right">Price today</TableHead>
              <TableHead>Price history</TableHead>
              {canEdit && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 && (
              <TableRow>
                <TableCell colSpan={canEdit ? 8 : 7} className="py-6 text-center text-muted-foreground">
                  No charges match.
                </TableCell>
              </TableRow>
            )}
            {entries.map((entry) => (
              <TableRow key={entry.chargeCode} className="align-top">
                <TableCell className="font-mono text-xs">{entry.chargeCode}</TableCell>
                <TableCell>
                  {entry.description}
                  {entry.chargeType === "PROFESSIONAL" && (
                    <Badge variant="outline" className="ml-2 font-normal">
                      Doctor fee
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{entry.department.name}</TableCell>
                <TableCell className="font-mono text-xs">{entry.revenueCode ?? ""}</TableCell>
                <TableCell className="font-mono text-xs">
                  {entry.procedureCode ? `${entry.procedureCode.code}` : ""}
                  {entry.procedureCode && <span className="block font-sans text-muted-foreground">{entry.procedureCode.system}</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {entry.current ? formatCents(entry.current.unitPriceCents) : "None"}
                  {entry.upcoming && (
                    <span className="block text-xs text-amber-700 dark:text-amber-300">
                      {formatCents(entry.upcoming.unitPriceCents)} from {formatDateOnly(entry.upcoming.effectiveFrom)}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">
                      {entry.history.length} {entry.history.length === 1 ? "price" : "prices"}
                    </summary>
                    <ul className="mt-1 grid gap-0.5 tabular-nums">
                      {entry.history.map((row) => (
                        <li key={row.id}>
                          {formatCents(row.unitPriceCents)}: {formatDateOnly(row.effectiveFrom)} to{" "}
                          {row.effectiveTo ? formatDateOnly(row.effectiveTo) : "open"}
                        </li>
                      ))}
                    </ul>
                  </details>
                </TableCell>
                {canEdit && (
                  <TableCell>
                    <PriceChangeButton
                      chargeCode={entry.chargeCode}
                      description={entry.description}
                      currentPrice={entry.current ? formatCents(entry.current.unitPriceCents) : "no price"}
                      earliestDate={earliestDate}
                    />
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
