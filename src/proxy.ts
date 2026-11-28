import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/** Pages a signed-out visitor may open. Everything else needs a session cookie. */
const PUBLIC_PATHS = new Set(["/login"]);

/**
 * Content-Security-Policy with a fresh nonce per request: only scripts this server rendered
 * (Next.js adds the nonce to them) can run, so injected markup can't run JavaScript (XSS).
 * Inline style attributes stay allowed: dialogs and charts set them, and styles can't run code.
 */
function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  // Optimistic check only: is there a session cookie at all? The real check (valid session,
  // role, permission, MFA) happens in the data access layer (src/lib/session.ts).
  if (!PUBLIC_PATHS.has(request.nextUrl.pathname) && !getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Static files in public/ (icons, select.css) skip the proxy.
      source: "/((?!api|_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|ico|webp|css)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
