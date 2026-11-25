import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HOSPITAL_NAME, isDemoMode } from "@/lib/demo";
import { getCurrentUser } from "@/lib/session";
import { DemoLogins } from "./demo-logins";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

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
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <div>
          <p className="text-sm font-medium opacity-80">{HOSPITAL_NAME}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Patient Financial Services</h1>
          <p className="mt-3 max-w-sm text-sm opacity-80">
            Revenue cycle for outpatient and emergency department billing: registration, coding,
            claims, remittances and denials.
          </p>
        </div>
        <ul className="grid gap-2 text-sm opacity-90">
          <li>UB-04 (837I) and CMS-1500 (837P) claims</li>
          <li>Claim scrubber, 835 remittance posting, denial work queues</li>
          <li>Role-based access, audit trail, automatic sign-out</li>
        </ul>
      </aside>

      <main className="flex items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-md gap-6">
          {demo && (
            <p className="rounded-md bg-amber-100 px-3 py-2 text-center text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              Demo environment. All patients, payers and staff are fictional.
            </p>
          )}

          {notice && (
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Sign in</CardTitle>
              <CardDescription>Use your hospital staff account.</CardDescription>
            </CardHeader>
            <CardContent>
              <LoginForm />
            </CardContent>
          </Card>

          {demo && (
            <Card>
              <CardHeader>
                <CardTitle>Try a demo role</CardTitle>
                <CardDescription>Each role sees different menus and data.</CardDescription>
              </CardHeader>
              <CardContent>
                <DemoLogins />
              </CardContent>
            </Card>
          )}

          <p className="text-center text-xs text-muted-foreground">
            Authorized users only. All activity is logged and monitored.
          </p>
        </div>
      </main>
    </div>
  );
}
