"use client";

import { useState, useTransition } from "react";
import { Button, Field, Input, TableScroll, Textarea } from "@/components/ui";
import { applyResults, recapNumbers, wholeDollars, type EventRecap, type RecapDish } from "@/lib/menus/custom-menu-recap";
import { money, num } from "@/lib/recipes/costing";
import { saveRecap } from "./actions";

const text = (value: number | null | undefined) => (value == null ? "" : String(value));

export function ResultsForm({ menuId, recap, dishes }: { menuId: string; recap: EventRecap | null; dishes: RecapDish[] }) {
  const [lines, setLines] = useState(() => Object.fromEntries(dishes.map((dish) => [dish.id, { sold: text(dish.sold), sales: text(dish.sales) }])));
  const [guests, setGuests] = useState(text(recap?.guests)), [notes, setNotes] = useState(recap?.notes ?? "");
  const [error, setError] = useState(""), [pending, start] = useTransition();
  const set = (id: string, field: "sold" | "sales", value: string) => setLines((all) => ({ ...all, [id]: { ...all[id], [field]: value } }));
  const save = (relock: boolean) => start(async () => {
    const reply = await saveRecap({ id: menuId, savedAt: recap?.savedAt ?? null, relock, guests, notes, dishes: lines })
      .catch(() => ({ error: "Couldn’t save. Check your connection, then try again. Your numbers are still here." }));
    setError(reply.error);
  });
  // A running total to check against the register report before saving.
  const typed = applyResults(dishes, { guests: "", notes: "", dishes: lines });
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
