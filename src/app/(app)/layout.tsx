import { LogOut } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IDLE_TIMEOUT_SECONDS } from "@/lib/auth";
import { HOSPITAL_NAME, isDemoMode } from "@/lib/demo";
import { navFor } from "@/lib/nav";
import { ROLE_LABELS } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { signOutAction } from "./actions";
import { IdleTimer } from "./idle-timer";
import { SidebarNav } from "./sidebar-nav";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();

  return (
    <div className="flex min-h-screen flex-col">
      {isDemoMode() && (
        <div className="bg-amber-100 px-4 py-1 text-center text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Demo environment. All patients, payers and staff are fictional.
        </div>
      )}

      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 border-r bg-muted/30 p-4 md:block">
          <div className="mb-6 px-2">
            <p className="text-sm font-semibold">Medical Biller</p>
            <p className="text-xs text-muted-foreground">{HOSPITAL_NAME}</p>
          </div>
          <SidebarNav items={navFor(user.role)} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center justify-end gap-3 border-b px-4 md:px-6">
            <div className="text-right leading-tight">
              <p className="text-sm font-medium">{user.name}</p>
              <p className="text-xs text-muted-foreground">{user.email}</p>
            </div>
            <Badge variant="secondary">{ROLE_LABELS[user.role]}</Badge>
            <form action={signOutAction}>
              <Button type="submit" variant="ghost" size="sm">
                <LogOut aria-hidden />
                Sign out
              </Button>
            </form>
          </header>
          <main className="flex-1 p-4 md:p-6">{children}</main>
        </div>
      </div>

      <IdleTimer timeoutSeconds={IDLE_TIMEOUT_SECONDS} />
    </div>
  );
}
