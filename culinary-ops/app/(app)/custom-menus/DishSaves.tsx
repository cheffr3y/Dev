"use client";

import { useRouter } from "next/navigation";
import { createContext, startTransition, useContext, useEffect, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { SaveStatus } from "@/components/SaveStatus";
import { DISH_FIELDS, readDishChange, sameDishValue, type DishField, type DishValues } from "@/lib/menus/custom-menu-dish";
import { guardLeaving } from "@/lib/workspace/leave-guard";
import { LOST_CONNECTION, RowSaves, rowStatus, rowValue, type SaveReply } from "@/lib/workspace/row-saves";

// Every dish on the page saves when the chef leaves its row. What's typed is held here, above the
// tables, so it survives a refresh or a dish moving to another section.

type Saves = { store: RowSaves; version: number; style: string };
const DishSavesContext = createContext<Saves | null>(null);
const WAIT_MS = 8000;

export function DishSavesProvider({ customMenuId, version, style, dishIds, children }: {
  customMenuId: string; version: number; style: string; dishIds: string[]; children: ReactNode;
}) {
  const router = useRouter();
  const [store] = useState(() => new RowSaves(async (id, patch): Promise<SaveReply> => {
    const response = await fetch(`/api/custom-menus/${customMenuId}/dishes/${id}`, { method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    try { return await response.json(); } catch { return { ok: false, error: LOST_CONNECTION }; }
  }, sameDishValue, () => startTransition(() => router.refresh())));

  const ids = dishIds.join(" ");
  useEffect(() => store.keepOnly(ids.split(" ")), [store, ids]);

  useEffect(() => {
    // Let running saves finish, then ask only if something still isn't saved.
    const ready = async () => {
      await Promise.race([store.settle(), new Promise((done) => setTimeout(done, WAIT_MS))]);
      return !store.unsaved() || window.confirm("A dish change hasn't been saved. Continue without it?");
    };
    let passing = false;
    const holdThen = async (event: Event, go: () => void) => {
      event.preventDefault(); event.stopImmediatePropagation();
      if (await ready()) { passing = true; try { go(); } finally { passing = false; } }
    };
    const onClick = (event: MouseEvent) => {
      if (passing || !store.unsaved() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.dataset.staysOnPage !== undefined) return;
      if (link.origin === location.origin && link.pathname === location.pathname && link.search === location.search) return;
      void holdThen(event, () => { if (link.isConnected) link.click(); else location.assign(link.href); });
    };
    // Other forms here (duplicate, change style, move a section) should see the saved dishes.
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement;
      if (passing || !store.unsaved() || form.dataset.dish !== undefined) return;
      const button = event.submitter;
      void holdThen(event, () => { if (form.isConnected) form.requestSubmit(button?.isConnected ? button : undefined); });
    };
    const onUnload = (event: BeforeUnloadEvent) => { if (store.unsaved()) event.preventDefault(); };
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    window.addEventListener("beforeunload", onUnload);
    const release = guardLeaving(ready);
    return () => {
      release();
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [store]);

  return <DishSavesContext value={{ store, version, style }}>{children}</DishSavesContext>;
}

export function useDish(id: string, saved: DishValues) {
  const saves = useContext(DishSavesContext);
  if (!saves) throw new Error("useDish needs DishSavesProvider");
  const { store, version, style } = saves;
  const row = useSyncExternalStore(store.subscribe, () => store.row(id), () => store.row(id));
  const value = (field: DishField) => rowValue(row, field, saved, version);

  function save(region: Element | null) {
    // A number box holding "-" or "1e" reports itself as blank, so ask the box directly.
    const unfinished = [...(region?.querySelectorAll("input") ?? [])].some((input) => input.validity.badInput);
    const latest = store.row(id);
    const before = Object.fromEntries(DISH_FIELDS.map((field) => [field, rowValue(latest, field, saved, version)])) as DishValues;
    store.leave(id, saved, version, (patch) => {
      if (unfinished) return "Finish the number you started, or clear it.";
      const change = readDishChange(before, patch, style);
      return change.ok ? null : change.error;
    });
  }
  return {
    value,
    set: (values: Partial<DishValues>) => store.type(id, values as Record<string, string>),
    dirty: Object.keys(row.draft).length > 0,
    /** Put on the dish's table row, or anything inside it. */
    leaving: {
      onBlur: (event: FocusEvent<HTMLElement>) => {
        const region = event.currentTarget.closest("tr");
        if (region?.contains(event.relatedTarget) || !document.hasFocus()) return;
        save(region);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement) || event.target.type === "radio") return;
        event.preventDefault();
        save(event.currentTarget.closest("tr"));
      },
    },
  };
}

/** Saving, Saved or Retry for one dish. Quiet until something changes. */
export function DishSaveStatus({ id }: { id: string }) {
  const saves = useContext(DishSavesContext)!;
  const row = useSyncExternalStore(saves.store.subscribe, () => saves.store.row(id), () => saves.store.row(id));
  const { state, message } = rowStatus(row);
  if (state === "idle") return null;
  return <SaveStatus state={state} message={message} onRetry={row.failure ? () => saves.store.retry(id) : undefined} className="max-w-44 text-xs" />;
}
