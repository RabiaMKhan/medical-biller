"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm() {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [mfaStep, setMfaStep] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  async function onSubmit(values: LoginValues) {
    setFormError(null);
    const { data, error } = await authClient.signIn.email(values);
    if (error) {
      setFormError(
        error.status === 429
          ? "Too many sign-in attempts. Wait a minute and try again."
          : (error.message ?? "Sign-in failed. Try again."),
      );
      return;
    }
    // Password was right and MFA is on: the session only starts after the code.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return setMfaStep(true);
    router.replace("/dashboard");
    router.refresh();
  }

  if (mfaStep) return <MfaCodeForm />;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="email">Work email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          aria-invalid={!!errors.email}
          {...register("email")}
        />
        {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.password}
          {...register("password")}
        />
        {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
      </div>
      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

/** Second step: a code from the authenticator app, or one of the backup codes. */
function MfaCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const value = code.replace(/\s/g, "");
    const { error } = backup ? await authClient.twoFactor.verifyBackupCode({ code: value }) : await authClient.twoFactor.verifyTotp({ code: value });
    setBusy(false);
    if (error) {
      setError(
        error.status === 429
          ? "Too many wrong codes. Wait and try again, or ask an administrator."
          : error.status === 401 && /cookie/i.test(error.message ?? "")
            ? "This sign-in expired. Start again with your password."
            : backup
              ? "That backup code didn't work. Each code works only once."
              : "That code didn't work. Try the newest code from your app.",
      );
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="mfa-code">{backup ? "Backup code" : "6-digit code from your authenticator app"}</Label>
        <Input
          id="mfa-code"
          inputMode={backup ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoFocus
          value={code}
          onChange={(event) => setCode(event.target.value)}
          className="font-mono tracking-widest"
        />
      </div>
      <Button type="submit" size="lg" disabled={busy || code.trim() === ""}>
        {busy ? "Checking…" : "Verify"}
      </Button>
      <button type="button" className="text-left text-xs text-muted-foreground underline" onClick={() => (setBackup(!backup), setCode(""), setError(null))}>
        {backup ? "Use the authenticator app instead" : "Lost your phone? Use a backup code"}
      </button>
    </form>
  );
}
