// CSV writer for exports. Two safety rules:
//  1. RFC 4180 quoting: a cell with a comma, quote or line break is wrapped in quotes.
//  2. Formula injection (CWE-1236): a cell that starts with = + - @ tab or CR would run as a
//     formula in Excel, so it gets a leading apostrophe. Audit details hold user-typed text.
type Cell = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
