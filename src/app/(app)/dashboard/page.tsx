import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDashboardStats, getMySignInActivity } from "@/lib/data/dashboard";
import { formatDateTime } from "@/lib/format";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, roles, type Resource } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Dashboard" };

const RESOURCE_LABELS: Record<Resource, string> = {
  user: "Staff accounts",
  session: "Sessions",
  patient: "Patients",
  coverage: "Insurance coverage",
  encounter: "Encounters",
  coding: "Coding",
  charge: "Charges",
  claim: "Claims",
  payment: "Payments",
  denial: "Denials",
  adjustment: "Adjustments",
  report: "Reports",
  auditLog: "Audit log",
  chargeMaster: "Charge master",
  payer: "Payers",
};

const ACTIVITY_LABELS = {
  LOGIN: "Signed in",
  LOGIN_FAILED: "Failed sign-in",
  LOGOUT: "Signed out",
} as const;

export default async function DashboardPage() {
  const user = await requireUser();
  const [stats, activity] = await Promise.all([getDashboardStats(user), getMySignInActivity(user)]);
  const access = Object.entries(roles[user.role].statements) as [Resource, readonly string[]][];

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.name.split(" ")[0]}</h1>
        <p className="text-sm text-muted-foreground">
          {ROLE_LABELS[user.role]}: {ROLE_DESCRIPTIONS[user.role]}
        </p>
      </div>

      <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label} size="sm">
            <CardHeader>
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle className="text-3xl font-semibold group-data-[size=sm]/card:text-3xl">{stat.value.toLocaleString("en-US")}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{stat.hint}</CardContent>
          </Card>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your access</CardTitle>
            <CardDescription>What the {ROLE_LABELS[user.role]} role can do. Everything else is blocked on the server.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {access
                .filter(([, actions]) => actions.length > 0)
                .map(([resource, actions]) => (
                  <li key={resource} className="grid grid-cols-[9rem_1fr] items-start gap-2 text-sm">
                    <span className="pt-0.5">{RESOURCE_LABELS[resource]}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {actions.map((action) => (
                        <Badge key={action} variant="outline" className="font-normal">
                          {action}
                        </Badge>
                      ))}
                    </span>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent sign-in activity</CardTitle>
            <CardDescription>If you don&apos;t recognise an entry, tell IT security.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {activity.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 py-2">
                  <span className={entry.action === "LOGIN_FAILED" ? "text-destructive" : undefined}>
                    {ACTIVITY_LABELS[entry.action as keyof typeof ACTIVITY_LABELS]}
                  </span>
                  <span className="text-right text-xs text-muted-foreground">
                    {formatDateTime(entry.occurredAt)}
                    <br />
                    {entry.ipAddress ?? "local network"}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
