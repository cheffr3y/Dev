"use client";

import type { ReactNode } from "react";
import { Input } from "@/components/ui";
import { money, pct } from "@/lib/recipes/costing";
import { convertQty, unitLabel } from "@/lib/recipes/units";
import type { DishValues } from "@/lib/menus/custom-menu-dish";
import { UnitSelect } from "./CustomMenuForms";
import { DishSaveStatus, useDish } from "./DishSaves";

// One à la carte dish in the costing table. Price, food cost %, margin and
// the price at target recalculate as you type, and the row saves when you leave it.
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
  recipePrice: number | null; // the recipe's saved price for this portion, used when the dish has none
  saved: DishValues;
};

const number = (text: string) => (text.trim() === "" ? null : Number(text));

export function DishCostingRow({ dish, targetFcp, canEdit, children }: {
  dish: DishCostingFields; targetFcp: number; canEdit: boolean; children: ReactNode;
}) {
  const edit = useDish(dish.id, dish.saved);
  const qty = edit.value("portionQty"), price = edit.value("menuPrice"), orders = edit.value("expectedOrders");
  // With no saved unit, the portion is in the unit the plan used.
  const unit = edit.value("portionUnit") || dish.portionUnit || dish.units[0] || "";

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

  return <tr className={edit.dirty ? "bg-primary/5" : undefined} {...(canEdit ? edit.leaving : {})}>
    <td className="min-w-64 align-top">{children}</td>
    <td className="align-top">
      {canEdit ? <div className="flex min-w-36 gap-1">
        <Input aria-label="Portion size" name="portionQty" type="number" min="0" step="any" className="w-20" value={qty} onChange={(event) => edit.set({ portionQty: event.target.value, portionUnit: unit })} />
        <UnitSelect name="portionUnit" label="Portion unit" units={dish.units} value={unit} onChange={(next) => edit.set({ portionUnit: next })} placeholder="—" />
      </div> : <span className="font-mono text-xs">{qty} {unitLabel(unit)}</span>}
    </td>
    <td className="whitespace-nowrap text-right align-top tabular-nums">
      {plateCost != null ? money(plateCost) : edit.dirty && dish.portionCost != null ? <span className="text-xs text-zinc-500">Updates once saved</span> : "—"}
      {estimate && <span className="block text-xs text-watch-800">Estimate</span>}
    </td>
    <td className="align-top">
      {canEdit ? <Input aria-label="Menu price" name="menuPrice" type="number" min="0" step="0.01" className="w-24" value={price} placeholder={dish.recipePrice != null ? dish.recipePrice.toFixed(2) : "$"} onChange={(event) => edit.set({ menuPrice: event.target.value })} />
        : <span className="tabular-nums">{money(effectivePrice)}</span>}
      {canEdit && ownPrice == null && dish.recipePrice != null && <span className="mt-1 block text-xs text-zinc-500">Recipe price</span>}
    </td>
    <td className={`whitespace-nowrap text-right align-top font-semibold tabular-nums ${fcp == null ? "text-zinc-500" : over ? "text-safety-700" : "text-good-700"}`}>
      {fcp == null ? "—" : pct(fcp)}{fcp != null && <span className="block text-xs font-normal">{over ? "Over target" : "On target"}</span>}
    </td>
    <td className="whitespace-nowrap text-right align-top tabular-nums">{money(margin)}</td>
    <td className="whitespace-nowrap text-right align-top tabular-nums text-zinc-600">{money(atTarget)}</td>
    <td className="align-top">
      {canEdit ? <Input aria-label="Expected orders" name="expectedOrders" type="number" min="0" step="1" className="w-20" value={orders} placeholder="—" onChange={(event) => edit.set({ expectedOrders: event.target.value })} />
        : <span className="tabular-nums">{orders || "—"}</span>}
    </td>
    {canEdit && <td className="min-w-28 align-top"><DishSaveStatus id={dish.id} /></td>}
  </tr>;
}
