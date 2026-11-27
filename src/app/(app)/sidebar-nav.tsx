"use client";

import {
  BookOpenCheck,
  ClipboardList,
  CreditCard,
  FileSearch,
  FileText,
  Building2,
  LayoutDashboard,
  ListChecks,
  Mail,
  ShieldCheck,
  TriangleAlert,
  Users,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { NavIcon, NavItem } from "@/lib/nav";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  patients: UserRound,
  encounters: ClipboardList,
  coding: BookOpenCheck,
  claims: FileText,
  payments: CreditCard,
  denials: TriangleAlert,
  statements: Mail,
  reports: FileSearch,
  audit: ShieldCheck,
  users: Users,
  chargeMaster: ListChecks,
  payers: Building2,
};

const SECTIONS: NavItem["section"][] = ["Work", "Insights", "Admin"];

export function SidebarNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="grid gap-5">
      {SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => item.section === section);
        if (sectionItems.length === 0) return null;
        return (
          <div key={section} className="grid gap-1">
            <p className="px-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {section}
            </p>
            {sectionItems.map((item) => {
              const Icon = ICONS[item.icon];
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const className = cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                active ? "bg-primary/10 font-medium text-primary" : "text-foreground/80",
              );

              if (!item.ready) {
                return (
                  <span key={item.href} aria-disabled="true" className={cn(className, "cursor-default opacity-50")}>
                    <Icon className="size-4" aria-hidden />
                    {item.label}
                    <span className="ml-auto rounded bg-muted px-1.5 text-[10px] text-muted-foreground">Soon</span>
                  </span>
                );
              }
              return (
                <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn(className, "hover:bg-muted")}>
                  <Icon className="size-4" aria-hidden />
                  {item.label}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
