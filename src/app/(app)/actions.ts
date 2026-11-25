"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export async function signOutAction() {
  // The auth hook writes the LOGOUT audit row before the session is deleted.
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
