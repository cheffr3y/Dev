"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Input } from "@/components/ui";
import { money, pct } from "@/lib/recipes/costing";
import { convertQty, unitLabel } from "@/lib/recipes/units";
import { saveCustomMenuDishCosting, type CustomMenuFormState } from "./actions";
import { UnitSelect } from "./CustomMenuForms";

// One à la carte dish in the costing table. Price, food cost %, margin and
// the price at target recalculate as you type; Save stores them.
//
// Plate cost is linear in the portion, so a portion edit previews by scaling
// the saved plate cost (converting units where the recipe units allow). Where
// a unit can't be converted here (a purchased case priced by the piece), the
// preview waits for the save.

export type DishCostingFields = {
  id: string;
  portionQty: number | null;
  portionUnit: string | null;
  units: string[];
  portionCost: number | null;
  portionCostComplete: boolean;
  menuPrice: number | null; // the line's own price
  recipePrice: number | null; // the recipe's saved price for this portion, used when the line has none
  expectedOrders: number | null;
};

const initial: CustomMenuFormState = { error: "", saved: false };
const number = (text: string) => (text.trim() === "" ? null : Number(text));

export function DishCostingRow({ customMenuId, dish, targetFcp, canEdit, children }: {
  customMenuId: string; dish: DishCostingFields; targetFcp: number; canEdit: boolean; children: ReactNode;
}) {
  const [state, action, pending] = useActionState(saveCustomMenuDishCosting, initial);
  const saved = { qty: String(dish.portionQty ?? ""), unit: dish.portionUnit ?? dish.units[0] ?? "", price: dish.menuPrice == null ? "" : String(dish.menuPrice), orders: dish.expectedOrders == null ? "" : String(dish.expectedOrders) };
  const [qty, setQty] = useState(saved.qty);
  const [unit, setUnit] = useState(saved.unit);
  const [price, setPrice] = useState(saved.price);
  const [orders, setOrders] = useState(saved.orders);
  // A refresh after a save brings new saved values; take them once the form is clean.
  const [seen, setSeen] = useState(saved);
  if (seen.qty !== saved.qty || seen.unit !== saved.unit || seen.price !== saved.price || seen.orders !== saved.orders) {
    setSeen(saved);
    if (!pending) { setQty(saved.qty); setUnit(saved.unit); setPrice(saved.price); setOrders(saved.orders); }
  }
  const dirty = qty !== saved.qty || unit !== saved.unit || price !== saved.price || orders !== saved.orders;
  const formId = `dish-costing-${dish.id}`;

  const draftQty = number(qty);
  const scale = dish.portionCost != null && dish.portionQty && draftQty != null && draftQty > 0 ? convertQty(draftQty, unit, dish.portionUnit ?? unit) : null;
  const plateCost = scale != null && dish.portionCost != null && dish.portionQty ? dish.portionCost * (scale / dish.portionQty) : null;
  const ownPrice = number(price);
  const effectivePrice = ownPrice != null && ownPrice > 0 ? ownPrice : dish.recipePrice;
  const fcp = plateCost != null && effectivePrice ? (plateCost / effectivePrice) * 100 : null;
  const margin = plateCost != null && effectivePrice ? effectivePrice - plateCost : null;
  const atTarget = plateCost != null && targetFcp > 0 ? plateCost / (targetFcp / 100) : null;
  const over = fcp != null && fcp > targetFcp;
  const estimate = !dish.portionCostComplete && plateCost != null;

  return <tr className={dirty ? "bg-primary/5" : undefined}>
    <td className="min-w-64 align-top">{children}</td>
    <td className="align-top">
      {canEdit ? <div className="flex min-w-36 gap-1">
        <Input form={formId} aria-label="Portion size" name="portionQty" type="number" min="0" step="any" required className="w-20" value={qty} onChange={(event) => setQty(event.target.value)} />
        <UnitSelect form={formId} name="portionUnit" label="Portion unit" units={dish.units} value={unit} onChange={setUnit} placeholder="—" />
      </div> : <span className="font-mono text-xs">{qty} {unitLabel(unit)}</span>}
    </td>
    <td className="whitespace-nowrap text-right align-top tabular-nums">
      {plateCost != null ? money(plateCost) : dirty && dish.portionCost != null ? <span className="text-xs text-zinc-500">Save to update</span> : "—"}
      {estimate && <span className="block text-xs text-watch-800">Estimate</span>}
    </td>
    <td className="align-top">
      {canEdit ? <Input form={formId} aria-label="Menu price" name="menuPrice" type="number" min="0" step="0.01" className="w-24" value={price} placeholder={dish.recipePrice != null ? dish.recipePrice.toFixed(2) : "$"} onChange={(event) => setPrice(event.target.value)} />
        : <span className="tabular-nums">{money(effectivePrice)}</span>}
      {canEdit && ownPrice == null && dish.recipePrice != null && <span className="mt-1 block text-xs text-zinc-500">Recipe price</span>}
    </td>
    <td className={`whitespace-nowrap text-right align-top font-semibold tabular-nums ${fcp == null ? "text-zinc-400" : over ? "text-safety-700" : "text-good-700"}`}>
      {fcp == null ? "—" : pct(fcp)}{fcp != null && <span className="block text-xs font-normal">{over ? "Over target" : "On target"}</span>}
    </td>
    <td className="whitespace-nowrap text-right align-top tabular-nums">{money(margin)}</td>
    <td className="whitespace-nowrap text-right align-top tabular-nums text-zinc-600">{money(atTarget)}</td>
    <td className="align-top">
      {canEdit ? <Input form={formId} aria-label="Expected orders" name="expectedOrders" type="number" min="0" step="1" className="w-20" value={orders} placeholder="—" onChange={(event) => setOrders(event.target.value)} />
        : <span className="tabular-nums">{orders || "—"}</span>}
    </td>
    {canEdit && <td className="align-top">
      <form id={formId} action={action}>
        <input type="hidden" name="customMenuId" value={customMenuId} />
        <input type="hidden" name="id" value={dish.id} />
        <button disabled={pending || !dirty} className="rounded-md border border-hairline px-2.5 py-1 text-xs font-medium text-ink enabled:border-primary enabled:bg-primary/15 disabled:opacity-40">{pending ? "Saving…" : "Save"}</button>
      </form>
      {state.error && <p role="alert" className="mt-1 max-w-40 text-xs text-safety-700">{state.error}</p>}
      {state.saved && !dirty && <p role="status" className="mt-1 text-xs text-sage">Saved</p>}
    </td>}
  </tr>;
}
