import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArrowLeftRight, FileCheck2, Info, Lock, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { HOSPITAL_NAME, isDemoMode } from "@/lib/demo";
import { getCurrentUser } from "@/lib/session";
import { DemoLogins } from "./demo-logins";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const FEATURES = [
  {
    icon: FileCheck2,
    title: "Facility and professional claims",
    detail: "UB-04 (837I) and CMS-1500 (837P), checked by a claim scrubber before submission.",
  },
  {
    icon: ArrowLeftRight,
    title: "Remittances and denials",
    detail: "835 auto-posting, a matching queue, denial work queues and appeals.",
  },
  {
    icon: ShieldCheck,
    title: "Built for audits",
    detail: "Role-based access, an append-only audit trail, MFA and automatic sign-out.",
  },
];

const SIGN_OUT_REASONS: Record<string, string> = {
  idle: "You were signed out after 15 minutes without activity.",
  expired: "Your session ended. Please sign in again.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/dashboard");

  const { reason } = await searchParams;
  const notice = typeof reason === "string" ? SIGN_OUT_REASONS[reason] : undefined;
  const demo = isDemoMode();

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col">
        {/* Decoration only: a soft teal glow and a faint grid. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,oklch(0.74_0.11_188/0.22),transparent_55%),radial-gradient(ellipse_at_bottom_right,oklch(0.55_0.13_250/0.18),transparent_50%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)] bg-[linear-gradient(to_right,oklch(1_0_0/0.04)_1px,transparent_1px),linear-gradient(to_bottom,oklch(1_0_0/0.04)_1px,transparent_1px)] bg-[size:48px_48px]"
        />

        <div className="relative text-sidebar-accent-foreground">
          <Brand subtitle={HOSPITAL_NAME} />
        </div>

        <div className="relative my-auto max-w-lg py-12">
          <p className="text-sm font-medium text-sidebar-primary">Patient Financial Services</p>
          <h1 className="mt-3 text-4xl leading-tight font-semibold tracking-tight text-balance text-sidebar-accent-foreground">
            The hospital revenue cycle, from registration to payment.
          </h1>
          <p className="mt-4 text-base text-sidebar-foreground/80">
            Outpatient and emergency department billing: registration, coding, claims, remittances and
            denials in one place.
          </p>
          <ul className="mt-10 grid gap-4">
            {FEATURES.map(({ icon: Icon, title, detail }) => (
              <li key={title} className="flex gap-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sidebar-accent text-sidebar-primary ring-1 ring-sidebar-border">
                  <Icon className="size-4.5" aria-hidden />
                </span>
                <span className="text-sm">
                  <span className="block font-medium text-sidebar-accent-foreground">{title}</span>
                  <span className="text-sidebar-foreground/70">{detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-sidebar-foreground/50">
          Portfolio demo. Every patient, payer and staff member is fictional.
        </p>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="grid w-full max-w-md gap-6">
          <Brand subtitle={HOSPITAL_NAME} className="lg:hidden" />

          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
            <p className="mt-1 text-sm text-muted-foreground">Use your hospital staff account.</p>
          </div>

          {demo && (
            <p className="flex items-center gap-2 rounded-lg border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/15 dark:bg-amber-400/10 dark:text-amber-200">
              <Info className="size-3.5 shrink-0" aria-hidden />
              Demo environment. All patients, payers and staff are fictional.
            </p>
          )}

          {notice && (
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}

          <LoginForm />

          {demo && (
            <section aria-labelledby="demo-heading" className="grid gap-3">
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <h3 id="demo-heading" className="font-medium tracking-wide uppercase">
                  Or try a demo role
                </h3>
                <span className="h-px flex-1 bg-border" />
              </div>
              <p className="text-center text-xs text-muted-foreground">
                One click, no password. Each role sees different menus and data.
              </p>
              <DemoLogins />
            </section>
          )}

          <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <Lock className="size-3" aria-hidden />
            Authorized users only. All activity is logged and monitored.
          </p>
        </div>
      </main>
    </div>
  );
}
