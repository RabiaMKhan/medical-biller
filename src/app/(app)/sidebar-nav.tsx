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

/** Is this menu item the current page or one of its sub-pages? */
export function isActive(item: Pick<NavItem, "href">, pathname: string) {
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** Menu for the navy sidebar (desktop) and the slide-in menu (phones). */
export function SidebarNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="grid gap-6">
      {SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => item.section === section);
        if (sectionItems.length === 0) return null;
        return (
          <div key={section} className="grid gap-0.5">
            <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-sidebar-foreground/50 uppercase">
              {section}
            </p>
            {sectionItems.map((item) => {
              const Icon = ICONS[item.icon];
              const active = isActive(item, pathname);
              const className = cn(
                "group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-sidebar-primary"
                  : "text-sidebar-foreground",
              );
              const iconClass = cn(
                "size-4 shrink-0",
                active ? "text-sidebar-primary" : "text-sidebar-foreground/60 group-hover:text-sidebar-accent-foreground",
              );

              if (!item.ready) {
                return (
                  <span key={item.href} aria-disabled="true" className={cn(className, "cursor-default opacity-50")}>
                    <Icon className={iconClass} aria-hidden />
                    {item.label}
                    <span className="ml-auto rounded bg-sidebar-accent px-1.5 text-[10px]">Soon</span>
                  </span>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    className,
                    "outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  )}
                >
                  <Icon className={iconClass} aria-hidden />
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
