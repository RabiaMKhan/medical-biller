"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "scroll", "mousemove", "touchstart"] as const;
const STORAGE_KEY = "mb:last-activity"; // shared by all open tabs
const PING_EVERY_MS = 60_000;
const WARN_BEFORE_MS = 2 * 60_000;

function readSharedActivity(): number {
  try {
    return Number(window.localStorage.getItem(STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeSharedActivity(time: number) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(time));
  } catch {
    // Private mode or blocked storage: this tab still tracks itself.
  }
}

/**
 * Signs the user out after a period without activity, and keeps the
 * server session alive while they are active (one ping per minute at most).
 * The server enforces the same timeout, so this is the friendly half.
 */
export function IdleTimer({ timeoutSeconds }: { timeoutSeconds: number }) {
  const timeoutMs = timeoutSeconds * 1000;
  const lastActivity = useRef(0);
  const lastPing = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const markActive = useCallback(() => {
    const now = Date.now();
    // Throttle storage writes to one every 5 seconds.
    if (now - lastActivity.current > 5_000) writeSharedActivity(now);
    lastActivity.current = now;
  }, []);

  const ping = useCallback(async () => {
    lastPing.current = Date.now();
    const { data } = await authClient.getSession();
    // Full page load on purpose: it wipes any patient data held in client memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (!data) window.location.assign("/login?reason=expired");
  }, []);

  useEffect(() => {
    const start = Date.now();
    lastActivity.current = start;
    lastPing.current = start;
    writeSharedActivity(start);

    for (const event of ACTIVITY_EVENTS) window.addEventListener(event, markActive, { passive: true });

    const interval = window.setInterval(async () => {
      const last = Math.max(lastActivity.current, readSharedActivity());
      const left = timeoutMs - (Date.now() - last);

      if (left <= 0) {
        window.clearInterval(interval);
        await authClient.signOut().catch(() => undefined);
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload clears client memory
        window.location.assign("/login?reason=idle");
        return;
      }

      setSecondsLeft(left <= WARN_BEFORE_MS ? Math.ceil(left / 1000) : null);

      if (lastActivity.current > lastPing.current && Date.now() - lastPing.current >= PING_EVERY_MS) {
        await ping();
      }
    }, 5_000);

    return () => {
      window.clearInterval(interval);
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, markActive);
    };
  }, [markActive, ping, timeoutMs]);

  if (secondsLeft === null) return null;

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, "0");

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label="Session about to expire"
      className="fixed right-4 bottom-4 z-50 w-80 rounded-lg border bg-card p-4 shadow-lg"
    >
      <p className="text-sm font-medium">Still there?</p>
      <p className="mt-1 text-sm text-muted-foreground">
        You will be signed out in {minutes}:{seconds} to protect patient information.
      </p>
      <Button
        className="mt-3 w-full"
        onClick={() => {
          markActive();
          setSecondsLeft(null);
          void ping();
        }}
      >
        Stay signed in
      </Button>
    </div>
  );
}
