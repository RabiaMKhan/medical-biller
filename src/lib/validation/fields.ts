// Reusable form fields. Every schema runs twice: in the browser for quick feedback,
// and again in the server action, because the server must never trust the client.
import { z } from "zod";
import { parseDateOnly, parseHospitalDateTime } from "../dates";

const NAME = /^\p{L}[\p{L}\p{M}' .-]*$/u;
const NAME_MESSAGE = "Use letters, spaces, hyphens and apostrophes only";

export const requiredText = (label: string, max: number) =>
  z.string().trim().min(1, `Enter ${label}`).max(max, `Use ${max} characters or fewer`);

/** Empty input becomes null, so the database stores NULL rather than "". */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .transform((value) => value || null);

export const personName = (label: string) => requiredText(label, 50).regex(NAME, NAME_MESSAGE);

export const optionalPersonName = z
  .string()
  .trim()
  .max(50, "Use 50 characters or fewer")
  .refine((value) => value === "" || NAME.test(value), NAME_MESSAGE)
  .transform((value) => value || null);

/** <input type="date"> value → Date (UTC midnight). */
export const requiredDate = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter ${label}`)
    .refine((value) => value === "" || parseDateOnly(value) !== null, "Enter a real date")
    .transform((value) => parseDateOnly(value) as Date);

export const optionalDate = z
  .string()
  .trim()
  .refine((value) => value === "" || parseDateOnly(value) !== null, "Enter a real date")
  .transform((value) => (value ? parseDateOnly(value) : null));

/** <input type="datetime-local"> value on the hospital clock → the real instant. */
export const hospitalDateTime = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter ${label}`)
    .refine((value) => value === "" || parseHospitalDateTime(value) !== null, "Enter a real date and time")
    .transform((value) => parseHospitalDateTime(value) as Date);

/** Database IDs sent back from the browser are checked like any other input. */
export const recordId = (message: string) => z.uuid(message);
