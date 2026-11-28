import { Info } from "lucide-react";
import { cookies } from "next/headers";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { IDLE_TIMEOUT_SECONDS } from "@/lib/auth";
import { HOSPITAL_NAME, isDemoMode } from "@/lib/demo";
import { navFor } from "@/lib/nav";
import { ROLE_LABELS } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { signOutAction } from "./actions";
import { IdleTimer } from "./idle-timer";
import { MobileNav } from "./mobile-nav";
import { PageTrail } from "./page-trail";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu } from "./user-menu";

const SIGN_OUT_FORM_ID = "sign-out-form";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const items = navFor(user.role);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex h-14 shrink-0 items-center border-b border-sidebar-border px-5 text-sidebar-accent-foreground">
          <Brand subtitle={HOSPITAL_NAME} />
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-5">
          <SidebarNav items={items} />
        </div>
        <p className="shrink-0 border-t border-sidebar-border px-5 py-3 text-[11px] text-sidebar-foreground/50">
          Signed out after {IDLE_TIMEOUT_SECONDS / 60} min without activity
        </p>
      </aside>

      <div className="flex min-w-0 flex-col">
        {isDemoMode() && (
          <div className="flex items-center justify-center gap-2 border-b border-amber-200/80 bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900 dark:border-amber-400/15 dark:bg-amber-400/10 dark:text-amber-200">
            <Info className="size-3.5 shrink-0" aria-hidden />
            <span>Demo environment. All patients, payers and staff are fictional.</span>
          </div>
        )}

        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur-md md:px-8">
          <MobileNav items={items} hospitalName={HOSPITAL_NAME} />
          <PageTrail items={items} />
          <div className="ml-auto flex items-center gap-1.5">
            <ThemeToggle initial={theme} />
            <span aria-hidden className="mx-1 h-6 w-px bg-border" />
            <UserMenu
              name={user.name}
              email={user.email}
              roleLabel={ROLE_LABELS[user.role]}
              signOutFormId={SIGN_OUT_FORM_ID}
            />
            <form id={SIGN_OUT_FORM_ID} action={signOutAction} hidden />
          </div>
        </header>

        <main className="flex-1 px-4 py-6 md:px-8 md:py-8">
          <div className="mx-auto w-full max-w-[96rem]">{children}</div>
        </main>
      </div>

      <IdleTimer timeoutSeconds={IDLE_TIMEOUT_SECONDS} />
    </div>
  );
}
