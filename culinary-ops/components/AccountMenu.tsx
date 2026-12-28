"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOutAction } from "@/lib/auth/auth-actions";
import { initials } from "@/lib/navigation/initials";
import { activePage, navFor } from "@/lib/navigation/nav";

const ROLE_LABEL: Record<string, string> = { ADMIN: "Admin", MANAGER: "Manager", STAFF: "Staff" };

/** Your name and role, the Admin pages your role can open, and Sign out. */
export function AccountMenu({ name, role }: { name: string; role: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const [prevPath, setPrevPath] = useState(pathname);
  if (prevPath !== pathname) { setPrevPath(pathname); setOpen(false); }
  const groups = navFor(role), here = activePage(groups, pathname)?.page.href;

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); };
  }, [open]);

  return (
    <div ref={root} className="relative" onKeyDown={(event) => { if (event.key === "Escape" && open) { setOpen(false); trigger.current?.focus(); } }}>
      <button ref={trigger} type="button" aria-label="Your account" aria-expanded={open} aria-controls="account-menu" onClick={() => setOpen(!open)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-sm font-semibold text-brand hover:bg-selected">
        <span aria-hidden>{initials(name)}</span>
      </button>
      <div id="account-menu" hidden={!open} className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-line-strong bg-surface p-1.5 text-sm text-ink">
        <div className="border-b border-line px-3 pb-3 pt-2">
          <p className="truncate text-[15px] font-semibold">{name}</p>
          <p className="text-muted">{ROLE_LABEL[role] ?? role}</p>
        </div>
        {groups.filter((group) => group.account).map((group) => <nav key={group.key} aria-label={`${group.label} pages in your account menu`} className="border-b border-line py-1.5">
          <p aria-hidden className="px-3 pt-1 text-[13px] text-muted">{group.label}</p>
          <ul>{group.pages.map((page) => <li key={page.href}>
            <Link href={page.href} aria-current={page.href === here ? "page" : undefined} className="flex min-h-11 items-center rounded-lg px-3 hover:bg-selected aria-[current=page]:font-semibold">{page.label}</Link>
          </li>)}</ul>
        </nav>)}
        <form action={signOutAction} className="pt-1.5">
          <button type="submit" className="flex min-h-11 w-full items-center rounded-lg px-3 text-left hover:bg-selected">Sign out</button>
        </form>
      </div>
    </div>
  );
}
