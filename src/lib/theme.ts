/**
 * Light/dark preference. Stored in a plain cookie (not sensitive) so the server renders the
 * right class on <html>: no flash of the wrong theme and no inline script for the CSP to allow.
 */
export const THEME_COOKIE = "mb-theme";

export type Theme = "light" | "dark";

export function parseTheme(value: string | undefined): Theme {
  return value === "dark" ? "dark" : "light";
}
