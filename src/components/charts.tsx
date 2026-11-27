"use client";
// Small chart pieces for the reports page, following the dataviz rules: thin marks, a 2px
// surface gap between parts, labels in text colors (never the series color), a legend for
// multiple parts, and a hover/focus tooltip on every mark. Every value is also in a table.
import { useState } from "react";
import { cn } from "@/lib/utils";

function Tooltip({ value, label }: { value: string; label: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 grid -translate-x-1/2 gap-0.5 rounded-md border bg-popover px-2.5 py-1.5 text-left whitespace-nowrap text-popover-foreground shadow-md"
    >
      <span className="text-sm font-semibold tabular-nums">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  );
}

export type BarPart = { key: string; label: string; value: number; display: string; color: string; ink: "dark" | "light" };

/** One whole split into ordered parts (≤ 6): 28px tall, share printed where it fits. */
export function SegmentedBar({ parts, title }: { parts: BarPart[]; title: string }) {
  const [active, setActive] = useState<string | null>(null);
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const visible = parts.filter((p) => p.value > 0);
  const percent = (value: number) => `${Math.round((value / total) * 100)}%`;
  if (total <= 0) return <p className="text-sm text-muted-foreground">Nothing outstanding.</p>;

  return (
    <figure className="grid gap-2">
      <div className="flex h-7 w-full gap-0.5" aria-label={title} role="list">
        {visible.map((p) => {
          const share = p.value / total;
          return (
            <div
              key={p.key}
              role="listitem"
              tabIndex={0}
              aria-label={`${p.label}: ${p.display}, ${percent(p.value)}`}
              onPointerEnter={() => setActive(p.key)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(p.key)}
              onBlur={() => setActive(null)}
              className="relative flex min-w-0 items-center rounded px-2 text-xs font-medium outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring"
              style={{ width: `${share * 100}%`, background: `var(${p.color})`, color: p.ink === "dark" ? "#0b0b0b" : "#ffffff" }}
            >
              {share >= 0.09 && <span className="tabular-nums">{percent(p.value)}</span>}
              {active === p.key && <Tooltip value={p.display} label={`${p.label} · ${percent(p.value)} of total`} />}
            </div>
          );
        })}
      </div>
      <figcaption>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: `var(${p.color})` }} aria-hidden />
              {p.label}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

export type RankedRow = { key: string; label: string; sublabel?: string; value: number; display: string; detail: string };

/** Ranked horizontal bars, one hue, largest first: value at the bar's tip. */
export function RankedBars({ rows, title }: { rows: RankedRow[]; title: string }) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing to show.</p>;
  return (
    <ul className="grid gap-1" aria-label={title}>
      {rows.map((row) => (
        <li
          key={row.key}
          tabIndex={0}
          aria-label={`${row.label}: ${row.display}. ${row.detail}`}
          onPointerEnter={() => setActive(row.key)}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(row.key)}
          onBlur={() => setActive(null)}
          className={cn("grid items-center gap-x-3 rounded-md px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(10rem,16rem)_1fr]", active === row.key && "bg-muted/60")}
        >
          <span className="min-w-0 text-sm">
            {row.label}
            {row.sublabel && <span className="block truncate text-xs text-muted-foreground">{row.sublabel}</span>}
          </span>
          <span className="relative flex items-center gap-2">
            {/* shrink-0: the bar keeps its true length; the longest bar takes 60% so its value fits after it */}
            <span className="h-4 shrink-0 rounded-r" style={{ width: `${Math.max(1, (row.value / max) * 60)}%`, background: "var(--viz-bar)" }} />
            <span className="text-xs whitespace-nowrap tabular-nums">{row.display}</span>
            {active === row.key && <Tooltip value={row.display} label={row.detail} />}
          </span>
        </li>
      ))}
    </ul>
  );
}
