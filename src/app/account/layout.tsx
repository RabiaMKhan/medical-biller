import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HOSPITAL_NAME } from "@/lib/demo";
import { requireSignedIn } from "@/lib/session";
import { signOutAction } from "../(app)/actions";

/** Account setup (own password, MFA): signed in, but not yet allowed into the app. */
export default async function AccountLayout({ children }: LayoutProps<"/account">) {
  const user = await requireSignedIn();
  return (
    <div className="grid min-h-screen place-items-start justify-center bg-muted/30 px-4 py-12">
      <div className="grid w-full max-w-lg gap-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{HOSPITAL_NAME}</p>
            <p className="text-xs text-muted-foreground">Signed in as {user.email}</p>
          </div>
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm">
              <LogOut aria-hidden />
              Sign out
            </Button>
          </form>
        </div>
        {children}
      </div>
    </div>
  );
}
