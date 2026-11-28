import {
  ArrowLeftRight,
  ArrowRight,
  BookOpenCheck,
  Building2,
  ClipboardCheck,
  FileText,
  ListChecks,
  LogIn,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDashboardStats, getMySignInActivity, type DashboardStat, type DashboardStatKey } from "@/lib/data/dashboard";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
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

const ACTIVITY = {
  LOGIN: { label: "Signed in", icon: LogIn, tone: "bg-primary/10 text-primary" },
  LOGIN_FAILED: { label: "Failed sign-in", icon: ShieldAlert, tone: "bg-destructive/10 text-destructive" },
  LOGOUT: { label: "Signed out", icon: LogOut, tone: "bg-muted text-muted-foreground" },
} as const;

const STAT_ICONS: Record<DashboardStatKey, LucideIcon> = {
  patients: UserRound,
  inDepartment: Stethoscope,
  awaitingCoding: BookOpenCheck,
  readyToBill: FileText,
  openDenials: TriangleAlert,
  remitsToMatch: ArrowLeftRight,
  writeOffsToApprove: ClipboardCheck,
  activePayers: Building2,
  chargeMasterItems: ListChecks,
  staffAccounts: Users,
  auditEvents: ShieldCheck,
};

/** Queues where a non-zero count means money is stuck until someone acts. */
const NEEDS_ACTION: DashboardStatKey[] = ["openDenials", "remitsToMatch", "writeOffsToApprove"];

export default async function DashboardPage() {
  const user = await requireUser();
  const [stats, activity] = await Promise.all([getDashboardStats(user), getMySignInActivity(user)]);
  const access = Object.entries(roles[user.role].statements) as [Resource, readonly string[]][];
  const queues = stats.filter((stat) => stat.kind === "queue");
  const reference = stats.filter((stat) => stat.kind === "reference");

  return (
    <div className="grid gap-8">
      <div>
        <p className="text-sm font-medium text-primary">{ROLE_LABELS[user.role]}</p>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">Welcome back, {user.name.split(" ")[0]}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ROLE_DESCRIPTIONS[user.role]}</p>
      </div>

      {queues.length > 0 && (
        <section aria-labelledby="queues-heading" className="grid gap-3">
          <h2 id="queues-heading" className="text-sm font-semibold">
            Work queues
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            {queues.map((stat) => (
              <QueueTile key={stat.key} stat={stat} />
            ))}
          </div>
        </section>
      )}

      {reference.length > 0 && (
        <section aria-labelledby="glance-heading" className="grid gap-3">
          <h2 id="glance-heading" className="text-sm font-semibold">
            At a glance
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {reference.map((stat) => {
              const Icon = STAT_ICONS[stat.key];
              return (
                <div key={stat.key} className="flex items-center gap-3 rounded-lg border bg-card p-3 shadow-card sm:gap-3.5 sm:p-4">
                  <span className="hidden size-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground sm:grid">
                    <Icon className="size-4.5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xl font-semibold tracking-tight tabular-nums">{stat.value.toLocaleString("en-US")}</p>
                    <p className="truncate text-xs text-muted-foreground">{stat.label}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b">
            <CardTitle>Your access</CardTitle>
            <CardDescription>What the {ROLE_LABELS[user.role]} role can do. Everything else is blocked on the server.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {access
                .filter(([, actions]) => actions.length > 0)
                .map(([resource, actions]) => (
                  <li key={resource} className="flex items-start justify-between gap-4 py-2 text-sm">
                    <span className="pt-0.5">{RESOURCE_LABELS[resource]}</span>
                    <span className="flex flex-wrap justify-end gap-1">
                      {actions.map((action) => (
                        <span key={action} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                          {action}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader className="border-b">
            <CardTitle>Recent sign-in activity</CardTitle>
            <CardDescription>If you don&apos;t recognise an entry, tell IT security.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {activity.map((entry) => {
                const kind = ACTIVITY[entry.action as keyof typeof ACTIVITY] ?? ACTIVITY.LOGIN;
                const Icon = kind.icon;
                return (
                  <li key={entry.id} className="flex items-center gap-3 py-2.5">
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", kind.tone)}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className={cn("flex-1", entry.action === "LOGIN_FAILED" && "font-medium text-destructive")}>
                      {kind.label}
                    </span>
                    <span className="text-right text-xs text-muted-foreground">
                      {formatDateTime(entry.occurredAt)}
                      <span className="block font-mono">{entry.ipAddress ?? "local network"}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function QueueTile({ stat }: { stat: DashboardStat }) {
  const Icon = STAT_ICONS[stat.key];
  const needsAction = NEEDS_ACTION.includes(stat.key) && stat.value > 0;
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">{stat.label}</span>
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-md sm:size-9",
            needsAction ? "bg-amber-500/12 text-amber-700 dark:text-amber-400" : "bg-primary/10 text-primary",
          )}
        >
          <Icon className="size-4.5" aria-hidden />
        </span>
      </div>
      <p className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{stat.value.toLocaleString("en-US")}</p>
      <div className="hidden items-center justify-between gap-3 text-xs text-muted-foreground sm:flex">
        <span>{stat.hint}</span>
        {stat.href && (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            Open
            <ArrowRight className="size-3.5" aria-hidden />
          </span>
        )}
      </div>
    </>
  );
  const className =
    "group flex flex-col gap-2 rounded-lg border bg-card p-4 shadow-card transition-[border-color,box-shadow] outline-none sm:p-5";

  if (!stat.href) return <div className={className}>{content}</div>;
  return (
    <Link
      href={stat.href}
      prefetch={false}
      className={cn(className, "hover:border-primary/40 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50")}
    >
      {content}
    </Link>
  );
}
