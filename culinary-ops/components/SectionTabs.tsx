"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { activePage, badgeText, navFor, type NavCounts } from "@/lib/navigation/nav";
import { NavCount } from "./NavCount";
import { cn } from "./ui";

// The pages inside the current section, as a plain row under the top bar. Hidden for one-page
// sections and in print.
export function SectionTabs({ role, counts = {} }: { role: string; counts?: NavCounts }) {
  const pathname = usePathname();
  const current = activePage(navFor(role), pathname);
  if (!current || current.group.pages.length < 2) return null;
  return (
    <nav aria-label={`${current.group.label} pages`} className="section-tabs no-print overflow-x-auto border-b border-line bg-surface px-4 md:px-7">
      <ul className="flex gap-6">
        {current.group.pages.map((page) => {
          const active = page.href === current.page.href;
          const count = page.badge ? counts[page.badge] ?? 0 : 0;
          return <li key={page.href}>
            <Link href={page.href} aria-current={active ? "page" : undefined} aria-describedby={count ? `tab-count-${page.badge}` : undefined}
              className={cn("flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 pt-0.5 text-sm transition-colors focus-visible:-outline-offset-2",
                active ? "border-brand font-semibold text-ink" : "border-transparent text-muted hover:text-ink")}>
              {page.label}{page.badge && <NavCount badge={page.badge} count={count} />}
            </Link>
            {page.badge && count > 0 && <span id={`tab-count-${page.badge}`} hidden>{badgeText(page.badge, count)}</span>}
          </li>;
        })}
      </ul>
    </nav>
  );
}
