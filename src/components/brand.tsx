import { Activity } from "lucide-react";
import { cn } from "@/lib/utils";

/** App logo: a teal tile with a pulse line. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-teal-400 to-cyan-600 text-white shadow-sm ring-1 ring-white/15",
        className,
      )}
    >
      <Activity className="size-4.5" strokeWidth={2.5} />
    </span>
  );
}

export function Brand({ subtitle, className }: { subtitle?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-semibold tracking-tight">Medical Biller</p>
        {subtitle && <p className="truncate text-[11px] opacity-70">{subtitle}</p>}
      </div>
    </div>
  );
}
