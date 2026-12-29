"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Item } from "@prisma/client";
import { updateItem } from "@/app/(app)/items/actions";
import { IngredientFields } from "./IngredientFields";
import { IngredientMeasurements } from "./IngredientMeasurements";
import { Button } from "./ui";

const formValue = (form: HTMLFormElement) => JSON.stringify([...new FormData(form)]);

/** The ingredient page's own forms, for working on an ingredient without leaving the recipe. */
export function IngredientEditor({ item: loaded, vendors, onSaved }: { item: Item; vendors: { id: string; name: string }[]; onSaved: () => void }) {
  // Dates arrive from the API as text.
  const item: Item = { ...loaded, allergenReviewedAt: loaded.allergenReviewedAt && new Date(loaded.allergenReviewedAt) };
  const root = useRef<HTMLDivElement>(null), form = useRef<HTMLFormElement>(null), saved = useRef("");
  const [dirty, setDirty] = useState(false), [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false), [message, setMessage] = useState("");
  useEffect(() => { if (form.current) saved.current = formValue(form.current); }, []);
  // Applying a measurement change moves these on the server; the form must not post the old ones back.
  const applied = useRef(item.measurementRevision);
  useEffect(() => {
    if (!form.current || applied.current === item.measurementRevision) return;
    applied.current = item.measurementRevision;
    const before = new Map<string, unknown>(JSON.parse(saved.current)), unitMoved = before.get("unit") !== item.unit;
    const next = { unit: item.unit, unitCost: String(item.unitCost), packQty: String(item.packQty ?? ""), packUnit: item.packUnit ?? "", yieldFactor: String(item.yieldFactor) };
    for (const [name, value] of Object.entries(next)) {
      const input = form.current.elements.namedItem(name);
      // A price still being typed stays, unless the unit it was typed for has changed.
      if (input instanceof HTMLInputElement && (name !== "unitCost" || unitMoved || input.value === before.get(name))) input.value = value;
    }
    saved.current = JSON.stringify((JSON.parse(saved.current) as [string, unknown][]).map(([name, value]) => [name, name in next ? next[name as keyof typeof next] : value]));
    setDirty(formValue(form.current) !== saved.current);
  }, [item.measurementRevision, item.unit, item.unitCost, item.packQty, item.packUnit, item.yieldFactor]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (root.current?.querySelector('[data-unsaved="true"], [aria-busy="true"]')) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  function check() {
    if (!form.current) return;
    setDirty(formValue(form.current) !== saved.current); setMessage(""); setFailed(false);
  }
  async function save(element: HTMLFormElement) {
    if (saving) return;
    const data = new FormData(element);
    setSaving(true); setMessage(""); setFailed(false);
    try {
      await updateItem(data);
      // The label-check box records one review; leave it clear for the next one.
      const reviewed = element.elements.namedItem("allergenReviewed");
      if (reviewed instanceof HTMLInputElement && data.has("allergenReviewed")) reviewed.checked = false;
      data.delete("allergenReviewed");
      saved.current = JSON.stringify([...data]);
      // Anything typed while the save ran is still unsaved.
      setDirty(formValue(element) !== saved.current);
      setMessage("Ingredient saved."); onSaved();
    } catch { setFailed(true); setMessage("Could not save. Your edits are kept; check the fields and retry."); }
    finally { setSaving(false); }
  }
  return <div ref={root} className="space-y-5" onClickCapture={event => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (link && link.target !== "_blank" && root.current?.querySelector('[data-unsaved="true"]') && !window.confirm("This ingredient has unsaved changes. Leave without saving them?")) { event.preventDefault(); event.stopPropagation(); }
  }}>
    <p className="text-sm text-muted">Shared ingredient. Changes here apply to every recipe that uses it.</p>
    <form ref={form} autoComplete="off" data-unsaved={dirty || undefined} aria-busy={saving} className="space-y-5" onChange={check} onSubmit={event => { event.preventDefault(); void save(event.currentTarget); }}>
      <input type="hidden" name="id" value={item.id} />
      <IngredientFields item={item} vendors={vendors} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving || !dirty}>{saving ? "Saving…" : "Save ingredient"}</Button>
        {message && <p role={failed ? "alert" : "status"} className={`text-sm ${failed ? "text-danger" : "text-muted"}`}>{message}</p>}
      </div>
    </form>
    {/* Applying starts it over, with nothing left unsaved. */}
    <Unsaved key={item.measurementRevision}><IngredientMeasurements item={item} canEdit onApplied={done => { setFailed(false); setMessage(done); onSaved(); }} /></Unsaved>
  </div>;
}

/** Marks typing in a form that saves on its own, so closing the panel asks first. */
function Unsaved({ children }: { children: ReactNode }) {
  const [touched, setTouched] = useState(false);
  return <div data-unsaved={touched || undefined} onChange={() => setTouched(true)}>{children}</div>;
}
