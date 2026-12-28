"use client";
import { useEffect, useRef, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { patchUrl } from "@/lib/workspace/url-state";
import { Button } from "./ui";

// The one "create" pattern: a DrawerButton in PageHeader's action slot opens the page's form in a Drawer.
// It is a native modal dialog, so the browser supplies the backdrop, focus trap, Escape and focus return.

/** Opens a Drawer by id and puts the cursor in its first field. False when the page has no such drawer. */
export function openDrawer(id: string): boolean {
  const dialog = document.getElementById(id);
  if (!(dialog instanceof HTMLDialogElement)) return false;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector<HTMLElement>("form :is(input:not([type=hidden]), select, textarea):not(:disabled)")?.focus();
  return true;
}

export function DrawerButton({ drawer, children, ...props }: Omit<ComponentProps<typeof Button>, "type" | "onClick"> & { drawer: string }) {
  // Off until the page's scripts are ready, so an early click is never silently lost.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  return <Button type="button" aria-haspopup="dialog" aria-controls={drawer} disabled={!ready} onClick={() => openDrawer(drawer)} {...props}>{children}</Button>;
}

/** The form stays mounted while closed, so anything typed is still there when the drawer is reopened. */
export function Drawer({ id, title, openOnLoad = false, children }: { id: string; title: string; openOnLoad?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (openOnLoad) openDrawer(id); }, [id, openOnLoad]);
  return <dialog ref={ref} id={id} aria-labelledby={`${id}-title`}
    className="create-drawer no-print fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-3xl flex-col border-l border-hairline bg-canvas p-0 text-ink shadow-2xl backdrop:bg-black/50 open:flex"
    onMouseDown={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
    onClose={() => {
      // Without this, a refresh or the Back button would open a drawer the person already closed.
      const url = new URL(window.location.href);
      if (!url.searchParams.has("new")) return;
      if (url.hash === `#${id}`) url.hash = "";
      window.history.replaceState(null, "", patchUrl(url.href, { new: null }));
    }}>
    <div className="flex shrink-0 items-center justify-between gap-4 border-b border-hairline px-5 py-4">
      <h2 id={`${id}-title`} className="font-display text-xl font-semibold text-ink">{title}</h2>
      <Button type="button" variant="secondary" onClick={() => ref.current?.close()}>Close</Button>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
  </dialog>;
}

/** For forms that save and stay on the page: put inside the form to close its drawer once the save succeeds. */
export function CloseDrawerOnSave() {
  const { pending } = useFormStatus();
  const ref = useRef<HTMLSpanElement>(null), saving = useRef(false);
  useEffect(() => {
    if (saving.current && !pending) ref.current?.closest("dialog")?.close();
    saving.current = pending;
  }, [pending]);
  return <span ref={ref} hidden />;
}
