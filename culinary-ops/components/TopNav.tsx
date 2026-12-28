"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { activePage, badgeText, navFor, urgentCount, type NavCounts, type NavGroup } from "@/lib/navigation/nav";
import { NavCount } from "./NavCount";
import { cn } from "./ui";

/** The sections in the top bar. Admin lives in the account menu. */
export function TopNav({ role, counts = {} }: { role: string; counts?: NavCounts }) {
  const groups = navFor(role);
  const current = activePage(groups, usePathname());
  return (
    <nav aria-label="Main navigation" className="hidden lg:block">
      <ul className="flex gap-0.5">
        {groups.filter((group) => !group.account).map((group) => {
          const active = group.key === current?.group.key;
          // The section you are in already shows its pages as tabs right below the bar.
          return <TopNavEntry key={group.key} group={group} menu={!active && group.pages.length > 1} counts={counts}>
            <SectionLink group={group} active={active} count={urgentCount(group, counts)}
              className={cn("flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg px-[13px] text-sm transition-colors",
                active ? "bg-surface font-semibold text-brand" : "text-on-brand hover:bg-brand-soft hover:text-white")} />
          </TopNavEntry>;
        })}
      </ul>
    </nav>
  );
}

/** A section's link. Its name stays the visible word; the count is its description. */
export function SectionLink({ group, active, count, className, onClick }: {
  group: NavGroup; active: boolean; count: number; className: string; onClick?: () => void;
}) {
  const id = useId();
  const note = count > 0 ? badgeText("invoices", count) : "";
  return <>
    <Link href={group.pages[0].href} onClick={onClick} aria-current={active ? "page" : undefined}
      aria-describedby={note ? id : undefined} title={note || undefined} className={className}>
      {group.label}
      {note && <span aria-hidden className={cn("font-semibold", !active && "text-white")}>{count > 999 ? "999+" : count}</span>}
    </Link>
    {note && <span id={id} hidden>{note}</span>}
  </>;
}

// Hovering or focusing another section shows its pages, so any page is one step away. The menu is a
// DOM child of the row: moving the mouse onto it, or tabbing into it, keeps it open.
function TopNavEntry({ group, menu, counts, children }: { group: NavGroup; menu: boolean; counts: NavCounts; children: ReactNode }) {
  const id = useId();
  const row = useRef<HTMLLIElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Escape returns focus to the section link; that focus must not reopen the menu it just closed.
  const escaping = useRef(false);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [prevPath, setPrevPath] = useState(pathname);
  if (prevPath !== pathname) { setPrevPath(pathname); setOpen(false); }
  useEffect(() => () => clearTimeout(timer.current), []);

  const set = (next: boolean, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next && menu), delay);
  };

  return (
    <li ref={row} className="relative"
      onMouseEnter={() => set(true, 80)} onMouseLeave={() => set(false, 150)}
      onFocus={() => { if (escaping.current) { escaping.current = false; return; } set(true, 0); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) set(false, 0); }}
      onKeyDown={(event) => { if (event.key === "Escape" && open) { clearTimeout(timer.current); setOpen(false); escaping.current = true; row.current?.querySelector("a")?.focus(); escaping.current = false; } }}>
      {children}
      {open && menu && <div role="group" aria-label={`${group.label} pages`} className="absolute left-0 top-full z-50 pt-2">
        <ul className="min-w-56 rounded-xl border border-line-strong bg-surface p-1.5">
          {group.pages.map((page) => {
            const count = page.badge ? counts[page.badge] ?? 0 : 0;
            return <li key={page.href}>
              <Link href={page.href} aria-describedby={count ? `${id}-${page.badge}` : undefined}
                className="flex min-h-11 items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 text-sm text-ink hover:bg-selected">
                {page.label}{page.badge && <NavCount badge={page.badge} count={count} />}
              </Link>
              {page.badge && count > 0 && <span id={`${id}-${page.badge}`} hidden>{badgeText(page.badge, count)}</span>}
            </li>;
          })}
        </ul>
      </div>}
    </li>
  );
}
