import { PriceTrend } from "./PriceTrend";
import type { PriceTrend as Trend } from "@/lib/invoices/price-trends";
import { useId } from "react";
import { money, num, pct, preciseNum } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import type { RecipeCostSheet } from "@/lib/recipes/recipe-cost-sheet";

export function RecipeCosting({ costs, trends = {} }: { costs: RecipeCostSheet; trends?: Record<string, Trend | null> }) {
  const titleId = useId();
  const groups = [
    { label: "Ingredients", lines: costs.ingredients, subtotal: costs.ingredientsCost },
    { label: "Sub-recipes", lines: costs.components, subtotal: costs.componentsCost },
  ].filter((group) => group.lines.length > 0);
  return (
    <section aria-labelledby={titleId} className="recipe-costing mt-6">
      <h2 id={titleId} className="recipe-section-title border-b border-hairline pb-2 font-display text-[23px] italic text-ink">Recipe Costing</h2>
      <dl className="recipe-cost-summary my-3 grid grid-cols-2 gap-3 border-b border-hairline pb-3">
        {[
          { label: costs.complete ? "Total batch cost" : "Batch cost estimate", value: money(costs.totalCost) },
          { label: `Cost / ${costs.costUnit}`, value: money(costs.perUnit, 5) },
          ...(costs.menuPrice != null && costs.menuPrice > 0 ? [
            { label: `Menu price / ${costs.costUnit}`, value: money(costs.menuPrice, 5) },
            { label: "Food cost %", value: costs.complete ? pct(costs.foodCostPercent) : "— until fully costed" },
          ] : []),
        ].map((stat) => (
          <div key={stat.label}>
            <dt className="font-mono text-[9px] uppercase tracking-wide text-zinc-500">{stat.label}</dt>
            <dd className="mt-1 font-mono text-sm tabular-nums text-ink">{stat.value}</dd>
          </div>
        ))}
      </dl>
      {!costs.complete && <p className="mb-3 border-l-2 border-watch-600 bg-watch-50 px-2 py-1 text-[11px] text-watch-950">Incomplete: {costs.blockers.join("; ").toLowerCase()}. Costs here are an estimate.</p>}
      <div className="min-w-0 max-w-full overflow-x-auto print:overflow-visible"><table className="w-full text-left text-[11px]">
        <thead className="font-mono text-[9px] uppercase text-zinc-500">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">Item</th>
            <th scope="col" className="px-2 py-1 text-right font-medium">Qty</th>
            <th scope="col" className="px-2 py-1 text-right font-medium">Unit cost</th>
            <th scope="col" className="py-1 pl-2 text-right font-medium">Line cost</th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.label}>
            <tr><th scope="rowgroup" colSpan={4} className="pt-3 pb-1 font-mono text-[9px] uppercase text-gold">{group.label}</th></tr>
            {group.lines.map((line) => (
              <tr key={line.id} className="border-b border-dotted border-[#E2DDD5]">
                <th scope="row" className="py-1.5 pr-3 font-medium">
                  {line.name}
                  {group.label === "Ingredients" && <span className="block text-[10px] font-normal text-zinc-500">AP: {money(line.unitCost, 5)} / {line.costUnit}{line.yieldPercent != null ? ` · Edible yield ${preciseNum(line.yieldPercent)}%${line.yieldApplied ? " applied" : " (no trim adjustment on this quantity)"}` : line.waitingYieldPercent != null ? ` · Edible yield ${preciseNum(line.waitingYieldPercent)}% entered, not in this cost yet` : " · No yield set"}{line.edibleUnitCost != null && <> · EP: {money(line.edibleUnitCost, 5)} / {line.costUnit}</>}</span>}
                  {line.purchasedQuantity != null && <span className="block text-[10px] font-normal text-zinc-500">Purchased: {preciseNum(line.purchasedQuantity)} {line.purchasedUnit}</span>}
                  {!line.converted && <span className="block text-[9px] font-normal text-watch-800">Unit mismatch — verify cost</span>}
                </th>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">{num(line.quantity)} {unitLabel(line.unit)}</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{money(line.unitCost, 5)} / {line.costUnit}{group.label === "Ingredients" && <PriceTrend trend={trends[line.id]} />}</td>
                <td className="whitespace-nowrap py-1.5 pl-2 text-right tabular-nums">{money(line.cost)}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <th scope="row" colSpan={3} className="py-2">{group.label} subtotal</th>
              <td className="py-2 text-right font-mono tabular-nums">{money(group.subtotal)}</td>
            </tr>
          </tbody>
        ))}
        <tfoot className="border-t border-[#4B1F3B] text-ink">
          <tr>
            <th scope="row" colSpan={3} className="py-2">Total batch cost</th>
            <td className="py-2 text-right font-mono font-semibold tabular-nums">{money(costs.totalCost)}</td>
          </tr>
        </tfoot>
      </table></div>
      <p className="mt-2 text-[9px] text-zinc-500">AP = as-purchased price. EP = edible-portion cost after edible yield; line costs include applicable yield loss. Counts remain whole purchased items. Sub-recipe costs include their nested ingredients. Unit prices stay fixed when scaling.</p>
    </section>
  );
}
