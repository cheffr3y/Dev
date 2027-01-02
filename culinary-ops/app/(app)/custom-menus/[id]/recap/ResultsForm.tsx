"use client";

import { useState, useTransition } from "react";
import { Button, Field, Input, TableScroll, Textarea } from "@/components/ui";
import { applyResults, recapNumbers, wholeDollars, type EventRecap, type ExtraInput, type RecapDish } from "@/lib/menus/custom-menu-recap";
import { money, num } from "@/lib/recipes/costing";
import { saveRecap } from "./actions";

const text = (value: number | null | undefined) => (value == null ? "" : String(value));

const blank: ExtraInput = { title: "", price: "", cost: "", sold: "", sales: "" };
const EXTRA_FIELDS = [["title", "Item", "min-w-40"], ["price", "Price", "ml-auto max-w-24 text-right"], ["cost", "Plate cost (optional)", "ml-auto max-w-24 text-right"], ["sold", "Sold", "ml-auto max-w-24 text-right"], ["sales", "Net sales (optional)", "ml-auto max-w-32 text-right"]] as const;

export function ResultsForm({ menuId, recap, dishes: all }: { menuId: string; recap: EventRecap | null; dishes: RecapDish[] }) {
  const dishes = all.filter((dish) => !dish.extra);
  const [extras, setExtras] = useState(() => all.filter((dish) => dish.extra).map((dish, key) => ({ key, title: dish.title, price: text(dish.price), cost: text(dish.cost), sold: text(dish.sold), sales: text(dish.sales) })));
  const setExtra = (key: number, field: keyof ExtraInput, value: string) => setExtras((rows) => rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  const [lines, setLines] = useState(() => Object.fromEntries(dishes.map((dish) => [dish.id, { sold: text(dish.sold), sales: text(dish.sales) }])));
  const [guests, setGuests] = useState(text(recap?.guests)), [notes, setNotes] = useState(recap?.notes ?? "");
  const [error, setError] = useState(""), [pending, start] = useTransition();
  const set = (id: string, field: "sold" | "sales", value: string) => setLines((all) => ({ ...all, [id]: { ...all[id], [field]: value } }));
  const save = (relock: boolean) => start(async () => {
    const reply = await saveRecap({ id: menuId, savedAt: recap?.savedAt ?? null, relock, guests, notes, dishes: lines, extras: extras.map(({ title, price, cost, sold, sales }) => ({ title, price, cost, sold, sales })) })
      .catch(() => ({ error: "Couldn’t save. Check your connection, then try again. Your numbers are still here." }));
    setError(reply.error);
  });
  // A running total to check against the register report before saving.
  const ready = extras.filter((row) => row.title.trim() && row.sold.trim() && (row.price.trim() || row.sales.trim()));
  const typed = applyResults(dishes, { guests: "", notes: "", dishes: lines, extras: ready });
  const entered = typed.ok ? recapNumbers(typed.dishes.filter((dish) => dish.sold != null)).actual : null;
  return <form onSubmit={(event) => { event.preventDefault(); save(false); }} className="space-y-5">
    <TableScroll aria-label="Results by dish"><table className="event-table w-full min-w-[560px] text-sm">
      <thead><tr><th scope="col" className="w-[40%] text-left">Dish</th><th scope="col">Projected</th><th scope="col">Price</th><th scope="col">Sold</th><th scope="col">Net sales (optional)</th></tr></thead>
      <tbody>{dishes.map((dish) => <tr key={dish.id}>
        <th scope="row" className="text-left">{dish.title}</th>
        <td>{dish.expected == null ? "None" : num(dish.expected)}</td>
        <td>{dish.price == null ? "No price" : money(dish.price)}</td>
        <td><Input aria-label={`${dish.title}: sold`} inputMode="decimal" maxLength={20} className="ml-auto max-w-24 text-right" value={lines[dish.id].sold} onChange={(event) => set(dish.id, "sold", event.target.value)} /></td>
        <td><Input aria-label={`${dish.title}: net sales`} inputMode="decimal" maxLength={20} className="ml-auto max-w-32 text-right" value={lines[dish.id].sales} onChange={(event) => set(dish.id, "sales", event.target.value)} /></td>
      </tr>)}</tbody>
    </table></TableScroll>
    <section aria-labelledby="added-items">
      <h2 id="added-items" className="text-lg font-semibold tracking-[-0.02em]">Added that night</h2>
      <p className="mb-3 mt-1 text-sm text-muted">Anything that sold but wasn’t on this menu: a side of fries, a dessert, a flatbread. These stay on this recap only. Without a plate cost, an item counts in sales but not in food cost or margin.</p>
      {extras.length > 0 && <TableScroll aria-label="Added that night"><table className="event-table w-full min-w-[680px] text-sm">
        <thead><tr>{EXTRA_FIELDS.map(([field, label]) => <th key={field} scope="col" className={field === "title" ? "w-[32%] text-left" : undefined}>{label}</th>)}<th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>{extras.map((row, index) => <tr key={row.key}>
          {EXTRA_FIELDS.map(([field, label, className]) => <td key={field}><Input aria-label={`Added item ${index + 1}: ${label.replace(" (optional)", "").toLowerCase()}`} inputMode={field === "title" ? undefined : "decimal"} maxLength={field === "title" ? 200 : 20} className={className} autoFocus={field === "title" && !row.title} value={row[field]} onChange={(event) => setExtra(row.key, field, event.target.value)} /></td>)}
          <td><button type="button" aria-label={`Remove ${row.title || `added item ${index + 1}`}`} onClick={() => setExtras((rows) => rows.filter((one) => one.key !== row.key))} className="min-h-11 text-sm text-danger underline underline-offset-4">Remove</button></td>
        </tr>)}</tbody>
      </table></TableScroll>}
      <Button type="button" variant="secondary" className="mt-3" onClick={() => setExtras((rows) => [...rows, { ...blank, key: Math.max(-1, ...rows.map((row) => row.key)) + 1 }])}>Add an item</Button>
    </section>
    <p className="text-sm" role="status">{entered && <><strong className="font-semibold">Entered so far:</strong> {num(entered.orders)} sold, {entered.sales == null ? "sales need a price" : `${wholeDollars(entered.sales)} in sales`}. </>}<span className="text-muted">Type 0 for a dish that sold none. Without net sales, a dish counts at its menu price, so enter net sales where you had comps or discounts.</span></p>
    <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
      <Field label="Guests served (optional)"><Input inputMode="numeric" maxLength={20} value={guests} onChange={(event) => setGuests(event.target.value)} /></Field>
      <Field label="Notes for the team (optional, prints on the recap)"><Textarea rows={3} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="What worked, what ran out, what you’d change next year." /></Field>
    </div>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={pending}>{pending ? "Saving…" : "Save results"}</Button>
      {recap && <Button type="button" variant="secondary" disabled={pending} onClick={() => save(true)}>Update from menu</Button>}
    </div>
    <p className="text-[13px] text-muted">{recap ? "Update from menu also saves your counts, and replaces the locked projection, prices and plate costs with what the menu shows now." : "Saving locks your projection, prices and plate costs as they are now, so later invoices won’t change this recap."}</p>
  </form>;
}
