import { adminClient, inferAdditionalFields, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { auth } from "./auth";
import { ac, roles } from "./permissions";

export const authClient = createAuthClient({
  // The login form handles the MFA step itself (twoFactorRedirect), so no redirect page here.
  plugins: [adminClient({ ac, roles }), twoFactorClient(), inferAdditionalFields<typeof auth>()],
});
