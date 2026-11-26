"use client";

import { Button } from "@/components/ui/button";

/**
 * Generic on purpose: in production Next.js replaces server error messages with a
 * digest, so no patient data can leak into the browser through an error.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The page couldn&apos;t load. Try again, and if it keeps happening, contact IT support
        {digest ? (
          <>
            {" "}
            with reference <span className="font-mono">{digest}</span>
          </>
        ) : null}
        .
      </p>
      <Button className="mt-6" onClick={() => retry()}>
        Try again
      </Button>
    </div>
  );
}
