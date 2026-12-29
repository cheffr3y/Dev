// Shared render of a built shopping / pull list: the unscaled-recipe warning
// plus every raw ingredient grouped by category as a check-off table. Used by
// the standalone shopping-list page and inlined at the front of the cook packet
// so the prep team can pull or buy everything before building.

import { num } from "@/lib/recipes/costing";
import { buyText, type ShoppingList } from "@/lib/purchasing/shopping";

export function ShoppingListBody({ list }: { list: ShoppingList }) {
  return (
    <>
      {list.unscaledRecipes.length > 0 && (
        <div className="mt-4 border-2 border-watch-600 bg-watch-50 px-4 py-2 text-sm font-semibold text-watch-900">
          Couldn&apos;t scale {list.unscaledRecipes.join(", ")} — requested units don&apos;t convert to the base
          yield. Amounts below assume one base batch each; verify by hand.
        </div>
      )}

      <div className="mt-8 space-y-8">
        {list.categories.map((cat) => (
          <section key={cat.category} className="break-inside-avoid">
            <h3 className="border-b-2 border-zinc-900 pb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-zinc-900">
              {cat.category}
            </h3>
            <table className="mt-1 w-full text-sm">
              <tbody className="divide-y divide-zinc-100">
                {cat.items.map((it) => (
                  <tr key={it.itemId}>
                    {/* Check-off box for the shopper */}
                    <td className="print-write-in w-9 py-2 align-top">
                      <span className="print-check-box whitespace-nowrap font-mono" aria-label="Not pulled">[  ]</span>
                    </td>
                    <td className="py-2 pr-4 align-top text-zinc-900">{it.name}</td>
                    <td className="py-2 text-right align-top font-semibold tabular-nums text-zinc-900">
                      {it.amounts.map((a, i) => (
                        <div key={i}>
                          {num(a.qty)} <span className="font-normal text-zinc-600">{a.unit}</span>
                          {a.buy && <span className="block text-xs font-normal text-zinc-600">{buyText(a)}</span>}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </>
  );
}
