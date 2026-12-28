"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { SectionLink } from "./TopNav";
import { activePage, navFor, urgentCount, type NavCounts } from "@/lib/navigation/nav";
import { Brand } from "./Brand";
import { cn } from "./ui";

const noopSubscribe = () => () => {};

// Below 1024px: a button that slides the sections in from the left, since the top bar has no room
// for them there. The drawer stays mounted so it can animate both open and close; `inert` keeps it
// out of the tab order while hidden. It is portaled to <body> so no ancestor can clip the overlay.
export function MobileNav({ role, counts = {} }: { role: string; counts?: NavCounts }) {
  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const pathname = usePathname();
  const groups = navFor(role), current = activePage(groups, pathname)?.group.key;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on navigation so tapping a link dismisses the drawer (state
  // adjusted during render, per the React "derive state from props" pattern).
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setOpen(false);
  }

  // While open: lock body scroll, close on Escape, keep Tab inside the panel.
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>("a[href], button"),
      ).filter(element => element.getClientRects().length > 0);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const trigger = triggerRef.current;
    panelRef.current?.focus();
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
        aria-controls="mobile-navigation"
        className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white hover:bg-brand-soft lg:hidden"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          className="h-5 w-5"
        >
          <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
        </svg>
      </button>

      {mounted &&
        createPortal(
          <div
            className={cn(
              "fixed inset-0 z-50 transition-[visibility] duration-200 motion-reduce:transition-none lg:hidden",
              open ? "visible" : "invisible delay-200 motion-reduce:delay-0",
            )}
            aria-hidden={!open}
            inert={!open}
          >
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setOpen(false)}
              tabIndex={-1}
              className={cn(
                "absolute inset-0 bg-ink/50 transition-opacity duration-200 motion-reduce:transition-none",
                open ? "opacity-100" : "opacity-0",
              )}
            />
            <div
              ref={panelRef}
              id="mobile-navigation"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              tabIndex={-1}
              className={cn(
                "ops-theme on-brand relative flex h-full w-72 max-w-[85vw] flex-col bg-brand outline-none transition-transform duration-200 ease-out motion-reduce:transition-none",
                "pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pl-[calc(0.75rem+env(safe-area-inset-left))] pr-3",
                open ? "translate-x-0" : "-translate-x-full",
              )}
            >
              <div className="mb-6 flex items-center justify-between border-b border-brand-soft px-2 pb-4">
                <Brand />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close navigation"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-brand-soft"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    className="h-5 w-5"
                  >
                    <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <nav aria-label="Main navigation">
                  <ul className="space-y-1">
                    {groups.map((group) => <li key={group.key} className={cn(group.account && "mt-3 border-t border-brand-soft pt-3")}>
                      <SectionLink group={group} active={group.key === current} count={urgentCount(group, counts)} onClick={() => setOpen(false)}
                        className={cn("flex min-h-11 items-center gap-2 rounded-lg px-3 text-[15px]", group.key === current ? "bg-surface font-semibold text-brand" : "text-on-brand hover:bg-brand-soft hover:text-white")} />
                    </li>)}
                  </ul>
                </nav>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
