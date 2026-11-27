import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSignedIn } from "@/lib/session";
import { MfaSetup } from "./mfa-setup";

export const metadata: Metadata = { title: "Set up MFA" };

export default async function MfaPage() {
  const user = await requireSignedIn();
  if (user.passwordChangeRequired) redirect("/account/password");
  if (user.mfaEnabled) redirect("/dashboard");

  if (user.demo) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>MFA on shared demo accounts</CardTitle>
          <CardDescription>
            Demo accounts are shared by everyone who opens the demo, so they skip MFA (otherwise one visitor could lock the
            others out). To see the MFA setup, sign in as the System Admin and create your own staff account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/dashboard">Back to the dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return <MfaSetup email={user.email} />;
}
