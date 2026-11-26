// The shape every server action returns, so forms handle errors the same way.
// Messages never contain PHI: they describe the problem, not the record.
import { z } from "zod";

export type FieldErrors = Record<string, string[] | undefined>;

export type ActionError = { ok: false; error: string; fieldErrors?: FieldErrors };
export type ActionResult<T = null> = { ok: true; data: T } | ActionError;

export function invalidInput(error: z.ZodError): ActionError {
  return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(error).fieldErrors };
}

export function actionError(error: string, fieldErrors?: FieldErrors): ActionError {
  return { ok: false, error, fieldErrors };
}
