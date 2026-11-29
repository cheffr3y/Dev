"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

// Roadmap 4.8: four tabs instead of nine. Each groups the pages that belong together; the pages
// of the open tab show as small links underneath.
const GROUPS = [
  { label: "Overview", pages: [{ path: "", label: "Overview" }] },
  { label: "Menu & forecast", pages: [{ path: "/menu", label: "Menu & forecast" }, { path: "/builds", label: "Builds" }] },
  { label: "Accounting & proposal", pages: [{ path: "/accounting", label: "Accounting" }, { path: "/proposal", label: "Proposal" }] },
  { label: "Print", pages: [{ path: "/packet", label: "Print packet" }, { path: "/prep-sheet", label: "Prep sheet" }, { path: "/order-guide", label: "Order guide" }, { path: "/recipe-guide", label: "Recipe guide" }] },
];

export function FestivalTabs({ festivalId }: { festivalId: string }) {
  const pathname = usePathname();
  const base = `/festivals/${festivalId}`;
  const isActive = (path: string) => path === "" ? pathname === base : pathname.startsWith(base + path);
  const open = GROUPS.find(group => group.pages.some(page => isActive(page.path))) ?? GROUPS[0];
  return (
    <div className="no-print mb-6">
      <nav aria-label="Festival sections" className="flex flex-wrap gap-1 border-b border-hairline">
        {GROUPS.map(group => (
          <Link key={group.label} href={base + group.pages[0].path} aria-current={group === open ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-4 py-2 text-sm transition-colors",
              group === open ? "border-gold font-medium text-ink" : "border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-800")}>
            {group.label}
          </Link>
        ))}
      </nav>
      {open.pages.length > 1 && (
        <nav aria-label={`${open.label} pages`} className="mt-2 flex flex-wrap gap-4 text-sm">
          {open.pages.map(page => (
            <Link key={page.path} href={base + page.path} aria-current={isActive(page.path) ? "page" : undefined}
              className={isActive(page.path) ? "font-medium text-ink underline underline-offset-4" : "text-zinc-600 hover:text-ink"}>
              {page.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
