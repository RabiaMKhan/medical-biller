"use client";

import { Copy, Download, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

type Step = { name: "password" } | { name: "scan"; qr: string; key: string; backupCodes: string[] } | { name: "codes"; backupCodes: string[] };

/**
 * MFA setup: confirm the password, scan the QR code with an authenticator app, prove it
 * works with one code, then save the backup codes. The secret never leaves the browser
 * except in the server's own enable/verify calls; the QR code is drawn locally.
 */
export function MfaSetup({ email }: { email: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "password" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await authClient.twoFactor.enable({ password, method: "totp" });
    setBusy(false);
    setPassword("");
    if (error || !data || data.method !== "totp") return setError(error?.message ?? "Couldn't start MFA setup.");
    const key = new URL(data.totpURI).searchParams.get("secret") ?? "";
    const qr = await QRCode.toDataURL(data.totpURI, { margin: 1, width: 200 });
    setStep({ name: "scan", qr, key, backupCodes: data.backupCodes });
  }

  async function verify(event: FormEvent<HTMLFormElement>, backupCodes: string[]) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    setBusy(false);
    if (error) return setError(error.status === 429 ? "Too many tries. Wait a minute." : "That code didn't match. Check your phone's clock and try the newest code.");
    setStep({ name: "codes", backupCodes });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5" aria-hidden />
          Set up multi-factor authentication
        </CardTitle>
        <CardDescription>
          Staff accounts need a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) at
          every sign-in. This protects patient data even if a password leaks.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {step.name === "password" && (
          <form onSubmit={start} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="mfa-password">Confirm your password</Label>
              <Input id="mfa-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <Button type="submit" disabled={busy || password.length === 0}>
              {busy ? "Starting…" : "Continue"}
            </Button>
          </form>
        )}

        {step.name === "scan" && (
          <form onSubmit={(e) => verify(e, step.backupCodes)} className="grid gap-4">
            <ol className="grid gap-1 text-sm">
              <li>1. Open your authenticator app and add an account.</li>
              <li>2. Scan this QR code, or type the key below.</li>
              <li>3. Enter the 6-digit code the app shows.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL drawn in the browser */}
              <img src={step.qr} alt={`QR code to add ${email} to an authenticator app`} width={160} height={160} className="rounded-md border bg-white p-1" />
              <div className="grid gap-1 text-xs">
                <span className="text-muted-foreground">Setup key</span>
                <code className="break-all rounded bg-muted px-2 py-1 font-mono text-xs">{step.key.match(/.{1,4}/g)?.join(" ")}</code>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mfa-code">6-digit code</Label>
              <Input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,7}"
                maxLength={7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-40 font-mono tracking-widest"
                required
              />
            </div>
            <Button type="submit" disabled={busy || code.replace(/\s/g, "").length !== 6}>
              {busy ? "Checking…" : "Turn on MFA"}
            </Button>
          </form>
        )}

        {step.name === "codes" && (
          <div className="grid gap-4">
            <Alert>
              <AlertDescription>
                MFA is on. Save these backup codes somewhere safe. Each one works once, if you lose your phone. They won&apos;t be shown
                again.
              </AlertDescription>
            </Alert>
            <ul className="grid grid-cols-2 gap-1 rounded-md border bg-muted/40 p-3 font-mono text-sm">
              {step.backupCodes.map((backup) => (
                <li key={backup}>{backup}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(step.backupCodes.join("\n"))}>
                <Copy aria-hidden />
                Copy
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([`Medical Biller backup codes for ${email}\n\n${step.backupCodes.join("\n")}\n`], { type: "text/plain" }));
                  const link = Object.assign(document.createElement("a"), { href: url, download: "medical-biller-backup-codes.txt" });
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download aria-hidden />
                Download
              </Button>
            </div>
            <Button
              onClick={() => {
                router.replace("/dashboard");
                router.refresh();
              }}
            >
              I saved them, continue
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
