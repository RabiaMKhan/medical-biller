import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/session";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "Choose your password" };

export default async function PasswordPage() {
  const user = await requireSignedIn();
  if (!user.passwordChangeRequired) redirect("/dashboard");
  return <PasswordForm />;
}
