"use client";

import { useState } from "react";
import type { PriceTrend as Trend } from "@/lib/invoices/price-trends";
import { withPriceChange, type PriceImpactRecipe } from "@/lib/recipes/price-impact";
import { money, pct, unitMoney, preciseNum } from "@/lib/recipes/costing";
import { InspectorLink } from "./InspectorLink";
import { PriceTrend } from "./PriceTrend";
import { ScaledCost, ScaledQuantity, useRecipeWorkspace } from "./RecipeWorkspace";
import { Button, cn, TableScroll } from "./ui";
import { WhatIfSlider } from "./WhatIfSlider";

export type FormulaRow = {
  id: string; kind: "item" | "recipe" | "byproduct"; refId: string; name: string;
  quantity: number; unit: string; note: string | null; group: string | null;
  /** Null when it can't be costed; `flag` says why. */
  cost: number | null;
  flag: string | null;
  purchased: { quantity: number | null; unit: string; yieldPercent: number | null } | null;
  price: string | null; priceNote: string | null; old: boolean;
  allergens: string; trend: Trend | null;
  impact: { batchPart: number; dishes: PriceImpactRecipe[] } | null;
};

const biggest = (rows: FormulaRow[]) => rows.reduce<FormulaRow | null>((top, row) => row.cost !== null && row.cost > (top?.cost ?? 0) ? row : top, null) ?? rows[0];
function usePicked(rows: FormulaRow[]) {
  const workspace = useRecipeWorkspace();
  return { row: rows.find((row) => row.id === workspace?.picked) ?? biggest(rows), pick: workspace!.pick };
}

/** The recipe as it's read: amounts, what each line costs, and which line the panel is testing. */
export function RecipeFormula({ rows, total }: { rows: FormulaRow[]; total: number | null }) {
  const { row: current, pick } = usePicked(rows);
  const most = Math.max(0, ...rows.map((row) => row.cost ?? 0));
  if (!rows.length) return <p className="py-6 text-muted">No ingredients recorded.</p>;
  return <TableScroll aria-label="Recipe formula" id="recipe-ingredients" className="recipe-reading">
    <table className="w-full text-[15px]">
      <thead className="text-left"><tr><th className="w-[19%] pl-2 pr-3">Amount</th><th className="w-[41%] pr-3">Ingredient</th><th className="hidden w-[26%] pr-3 sm:table-cell">Share of cost</th><th className="pr-2 text-right">Cost</th></tr></thead>
      <tbody className="divide-y divide-line">{rows.map((row) => {
        const on = row.id === current?.id;
        return <tr key={row.id} id={row.kind === "item" ? `formula-item-${row.refId}` : undefined} aria-selected={on}>
          <td className="py-1 pl-2 pr-3 font-medium"><ScaledQuantity quantity={row.quantity} unit={row.unit} />{row.purchased && <span className="block text-[13px] font-normal text-muted">Buy {row.purchased.quantity === null ? "needs review" : <ScaledQuantity quantity={row.purchased.quantity} unit={row.purchased.unit} purchased />}</span>}{row.purchased?.yieldPercent != null && <span className="block text-[13px] font-normal text-muted">{preciseNum(row.purchased.yieldPercent)}% yield</span>}</td>
          <th scope="row" className="py-1 pr-3 text-left font-normal"><button type="button" aria-pressed={on} onClick={() => pick(row.id)} className="min-h-11 w-full text-left [overflow-wrap:anywhere]">{row.name}
            {(row.note || row.group || row.kind === "byproduct") && <span className="block text-[13px] text-muted">{[row.group, row.note].filter(Boolean).join(", ")}</span>}
            {row.flag && <span className="block text-[13px] text-warn">{row.flag}</span>}</button></th>
          <td className="hidden pr-3 sm:table-cell">{row.cost !== null && row.cost > 0 && <span className="block h-2.5 min-w-0.5 rounded-r bg-data" style={{ width: `${most > 0 ? row.cost / most * 100 : 0}%` }} title={total ? `${pct(row.cost / total * 100)} of the batch` : undefined} />}</td>
          <td className="pr-2 text-right">{row.kind === "byproduct" ? "Free" : row.cost === null ? <span className="text-warn">Unknown</span> : <ScaledCost value={row.cost} />}</td>
        </tr>;
      })}</tbody>
      <tfoot><tr className="font-semibold"><td className="py-3 pl-2" /><th scope="row" className="text-left font-semibold">Batch cost</th><td className="hidden sm:table-cell" /><td className="pr-2 text-right">{total === null ? <span className="text-warn">Incomplete</span> : <ScaledCost value={total} />}</td></tr></tfoot>
    </table>
  </TableScroll>;
}

/** The chosen line: what a different price would do, and what's on file for it. Nothing here saves. */
export function PriceTester({ recipeId, rows, total }: { recipeId: string; rows: FormulaRow[]; total: number | null }) {
  const { row } = usePicked(rows);
  const [test, setTest] = useState({ id: "", percent: 0 });
  if (!row) return null;
  const percent = test.id === row.id ? test.percent : 0;
  const name = row.name.split(",")[0].trim();
  return <div className="mt-7 space-y-3">
    {row.impact && total !== null && row.cost !== null && row.cost > 0 ? <>
      <WhatIfSlider label={`If ${name} price changes`} value={percent} min={-50} max={200} step={5} format={(value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}%`} onChange={(value) => setTest({ id: row.id, percent: value })}>
        <dl className="mt-1.5">
          <Change label="Standard batch" from={money(total)} to={money(total + row.impact.batchPart * percent / 100)} />
          {row.impact.dishes.slice(0, 3).map((dish) => {
            const now = withPriceChange(dish, 0), next = withPriceChange(dish, percent);
            return <div key={dish.id}><Change label={dish.id === recipeId ? "One plate" : `${dish.name} plate`} from={unitMoney(now.cost)} to={unitMoney(next.cost)} /><Change label={dish.id === recipeId ? "Food cost" : `${dish.name} food cost`} from={pct(now.foodCost)} to={pct(next.foodCost)} /></div>;
          })}
        </dl>
        <Button type="button" variant="secondary" className="mt-2" disabled={percent === 0} onClick={() => setTest({ id: row.id, percent: 0 })}>Reset</Button>
      </WhatIfSlider>
      <p className="text-sm text-muted">Pick any ingredient in the list to test its price. Nothing is saved.</p>
    </> : <p className="text-sm text-muted">{row.kind === "byproduct" ? `${row.name} is left over from another recipe, so it’s free here.` : total === null ? "Price every ingredient to test what a change would do." : "Pick an ingredient with a cost to test its price."}</p>}
    <section aria-label={`About ${row.name}`} className="border-t border-line-strong pt-4">
      <h2 className="text-lg font-semibold tracking-[-0.02em]"><InspectorLink kind={row.kind === "item" ? "item" : "recipe"} id={row.refId} className="underline decoration-line-strong underline-offset-4 hover:decoration-data">{row.name}</InspectorLink></h2>
      {row.price && <p className="mt-1">{row.price}{row.priceNote && " "}{row.priceNote && <span className={cn("ml-3", row.old ? "text-warn" : "text-muted")}>{row.priceNote}</span>}</p>}
      {row.trend && <div className="flex"><PriceTrend trend={row.trend} /></div>}
      <p className="mt-1 text-muted">{row.allergens ? `Contains ${row.allergens.toLowerCase()}` : "No allergens tagged"}</p>
    </section>
  </div>;
}

function Change({ label, from, to }: { label: string; from: string; to: string }) {
  return <div className="flex justify-between gap-4 border-t border-line py-2.5"><dt className="min-w-0 text-muted [overflow-wrap:anywhere]">{label}</dt><dd className="shrink-0 font-medium">{from === to ? from : `${from} to ${to}`}</dd></div>;
}
