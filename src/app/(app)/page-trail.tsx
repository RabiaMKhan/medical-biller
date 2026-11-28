"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/nav";
import { isActive } from "./sidebar-nav";

const LAST_SEGMENT_LABELS: Record<string, string> = { new: "New", edit: "Edit" };

/**
 * Breadcrumb in the top bar: menu section › page › sub-page. Built from the path only,
 * so it never shows patient names or record numbers.
 */
export function PageTrail({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const item = items
    .filter((candidate) => isActive(candidate, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (!item) return null;

  const deeper = pathname !== item.href;
  const lastSegment = pathname.split("/").at(-1) ?? "";
  const leaf = LAST_SEGMENT_LABELS[lastSegment] ?? "Details";

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1.5 text-sm">
        <li className="hidden text-muted-foreground sm:block">{item.section}</li>
        <li aria-hidden className="hidden text-muted-foreground/60 sm:block">
          <ChevronRight className="size-3.5" />
        </li>
        <li className="truncate">
          {deeper ? (
            <Link href={item.href} prefetch={false} className="text-muted-foreground hover:text-foreground">
              {item.label}
            </Link>
          ) : (
            <span aria-current="page" className="font-medium">
              {item.label}
            </span>
          )}
        </li>
        {deeper && (
          <>
            <li aria-hidden className="text-muted-foreground/60">
              <ChevronRight className="size-3.5" />
            </li>
            <li aria-current="page" className="font-medium">
              {leaf}
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}
