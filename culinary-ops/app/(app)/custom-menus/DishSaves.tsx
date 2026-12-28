"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, useTransition, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { SaveStatus } from "@/components/SaveStatus";
import { useLeaveGuard } from "@/components/useLeaveGuard";
import { DISH_FIELDS, readDishChange, sameDishValue, type DishField, type DishValues } from "@/lib/menus/custom-menu-dish";
import { LOST_CONNECTION, RowSaves, rowStatus, rowValue, type SaveReply } from "@/lib/workspace/row-saves";

// Every dish on the page saves when the chef leaves its form. What's typed is held here, above the
// table and the panel, so it survives a refresh or a dish moving to another section.

type Saves = { store: RowSaves; version: number; style: string; refreshing: boolean };
const DishSavesContext = createContext<Saves | null>(null);

export function DishSavesProvider({ customMenuId, version, style, dishIds, children }: {
  customMenuId: string; version: number; style: string; dishIds: string[]; children: ReactNode;
}) {
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const [store] = useState(() => new RowSaves(async (id, patch): Promise<SaveReply> => {
    const response = await fetch(`/api/custom-menus/${customMenuId}/dishes/${id}`, { method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    try { return await response.json(); } catch { return { ok: false, error: LOST_CONNECTION }; }
  }, sameDishValue, () => refresh(() => router.refresh())));

  const ids = dishIds.join(" ");
  useEffect(() => store.keepOnly(ids.split(" ")), [store, ids]);

  useLeaveGuard({
    unsaved: () => store.unsaved(),
    settle: () => store.settle(),
    message: "A dish change hasn't been saved. Continue without it?",
    stays: (place) => place.pathname === location.pathname && place.search === location.search,
    // Other forms here (duplicate, change style, move a section) should see the saved dishes.
    holdsForm: (form) => form.dataset.dish === undefined,
  });

  return <DishSavesContext value={{ store, version, style, refreshing }}>{children}</DishSavesContext>;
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
    /** Set values and send them now, for a button that says Save. */
    saveNow: (values: Partial<DishValues>) => { store.type(id, values as Record<string, string>); save(null); },
    /** Put on the dish's form, the element with data-dish. */
    leaving: {
      onBlur: (event: FocusEvent<HTMLElement>) => {
        const region = event.currentTarget.closest("[data-dish]");
        if (region?.contains(event.relatedTarget) || !document.hasFocus()) return;
        save(region);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement) || event.target.type === "radio") return;
        event.preventDefault();
        save(event.currentTarget.closest("[data-dish]"));
      },
    },
  };
}

/** True while saved dishes are loading back into the page. The address can't change until it's done: Next reloads the whole page if it does. */
export const useDishRefreshing = () => useContext(DishSavesContext)!.refreshing;

/** Every dish as it reads now, typing included. */
export function useDishValues<T extends { id: string; saved: DishValues }>(dishes: T[]): { dish: T; values: DishValues }[] {
  const { store, version } = useContext(DishSavesContext)!;
  useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  return dishes.map((dish) => ({ dish, values: Object.fromEntries(DISH_FIELDS.map((field) => [field, rowValue(store.row(dish.id), field, dish.saved, version)])) as DishValues }));
}

/** Saving, Saved or Retry for one dish. Quiet until something changes. */
export function DishSaveStatus({ id }: { id: string }) {
  const saves = useContext(DishSavesContext)!;
  const row = useSyncExternalStore(saves.store.subscribe, () => saves.store.row(id), () => saves.store.row(id));
  const { state, message } = rowStatus(row);
  if (state === "idle") return null;
  return <SaveStatus state={state} message={message} onRetry={row.failure ? () => saves.store.retry(id) : undefined} className="max-w-44 text-xs" />;
}
