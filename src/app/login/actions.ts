"use server";

import { isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { DEMO_USERS, isDemoMode } from "@/lib/demo";
import { isRoleName } from "@/lib/permissions";

/**
 * One-click sign-in as a demo staff member. Runs on the server, so the
 * demo password never reaches the browser. Turned off when DEMO_MODE isn't "true".
 */
export async function signInAsDemo(role: string): Promise<{ error: string } | void> {
  if (!isDemoMode()) return { error: "Demo sign-in is turned off." };
  if (!isRoleName(role)) return { error: "Unknown role." };

  const password = process.env.DEMO_PASSWORD;
  if (!password) return { error: "Demo password is not configured on the server." };

  try {
    await auth.api.signInEmail({
      body: { email: DEMO_USERS[role].email, password },
      headers: await headers(),
    });
  } catch (error) {
    return { error: isAPIError(error) ? error.message : "Sign-in failed. Try again." };
  }
  redirect("/dashboard");
}
