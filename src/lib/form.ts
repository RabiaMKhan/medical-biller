import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { FieldErrors } from "./action-result";

/** Show server-side field errors on the matching form inputs. */
export function applyFieldErrors<T extends FieldValues>(setError: UseFormSetError<T>, fieldErrors?: FieldErrors) {
  for (const [name, messages] of Object.entries(fieldErrors ?? {})) {
    if (messages?.[0]) setError(name as Path<T>, { type: "server", message: messages[0] });
  }
}
