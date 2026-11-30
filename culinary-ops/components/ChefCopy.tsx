// Roadmap 5.6: the chef's copy sheets every packet shares, built from the same
// recipe tree as its station cards: make-ahead list, station index and, where the
// packet has real quantities, the order list by vendor (rounded to case/pack).
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { buildFestivalOrderGuide, festivalItemMetaSelect, type FestivalItemMeta } from "@/lib/menus/festival";
import { collectPacketRecipes, formatMinutes, makeAheadList, stationIndex, type ChefCopyNode, type ChefCopyRecipe, type ChefCopyRoot } from "@/lib/print/chef-copy";
import type { ShoppingList } from "@/lib/purchasing/shopping";
import { num } from "@/lib/recipes/costing";
import { displayMeasure, unitLabel } from "@/lib/recipes/units";

const sheet = "chef-copy-sheet mt-7 border border-zinc-300 bg-white p-5 print:mt-0 print:break-before-page print:border-0 print:p-0";
const table = "w-full text-left text-[13px] leading-snug [&_td]:border-b [&_td]:border-zinc-200 [&_td]:px-1.5 [&_td]:py-1 [&_td]:align-top [&_th]:border-b [&_th]:border-zinc-200 [&_th]:px-1.5 [&_th]:py-1 [&_th]:align-top [&_thead]:bg-zinc-100 [&_tr]:break-inside-avoid";
const number = "whitespace-nowrap text-right tabular-nums";

function Header({ id, title, eventLabel }: { id: string; title: string; eventLabel: string }) {
  return (
    <header className="mb-3 border-b-2 border-ink pb-2 print:break-after-avoid">
      <p className="text-xs text-zinc-600">{eventLabel}</p>
      <h2 id={id} className="mt-1 font-display text-2xl text-ink">{title}</h2>
    </header>
  );
}

/**
 * `standardBatch`: the packet prints recipes at their saved batch (menu launch book, to-go),
 * so "Makes" is one batch and the order list is left off (there is no event quantity to buy for).
 * `orderGuideHref`: the packet already has its own order guide page (festivals); link to it instead.
 */
export async function ChefCopySheets({ idPrefix, roots, byId, eventLabel, shoppingList, standardBatch = false, orderGuideHref }: {
  idPrefix: string;
  roots: ChefCopyRoot[];
  byId: Map<string, ChefCopyNode>;
  eventLabel: string;
  shoppingList?: ShoppingList | null;
  standardBatch?: boolean;
  orderGuideHref?: string;
}) {
  const recipes = collectPacketRecipes(roots, byId).map((r) => standardBatch ? { ...r, batches: 1 } : r);
  if (recipes.length === 0) return null;
  const makeAhead = makeAheadList(recipes);
  const stations = stationIndex(recipes);
  const makes = (r: ChefCopyRecipe) => { const m = displayMeasure(r.batches * r.yieldQty, r.yieldUnit, false, true); return `${num(m.qty)} ${m.label}`; };
  const itemIds = shoppingList?.categories.flatMap((c) => c.items.map((i) => i.itemId)) ?? [];
  const orderGuide = shoppingList && itemIds.length > 0 ? buildFestivalOrderGuide(shoppingList,
    new Map((await prisma.item.findMany({ where: { id: { in: itemIds } }, select: festivalItemMetaSelect })).map((m) => [m.id, m as FestivalItemMeta])), new Map()) : null;
  const row = (r: ChefCopyRecipe) => (
    <tr key={r.id}>
      <th scope="row">{r.name}{r.subRecipe && <span className="block text-xs font-normal text-zinc-600">Sub-recipe</span>}</th>
      <td className="text-xs">{r.station ?? "—"}</td><td className={number}>{makes(r)}</td>
      <td className={`${number} ${r.minutes == null ? "font-semibold" : ""}`}>{r.minutes == null ? "No time set" : formatMinutes(r.minutes)}</td>
      <td className="text-xs">{r.holdLife ?? "—"}</td>
    </tr>
  );

  return <>
    <section className={sheet} aria-labelledby={`${idPrefix}-plan`}>
      <Header id={`${idPrefix}-plan`} title="Make-ahead list" eventLabel={eventLabel} />
      <p className="text-sm text-zinc-700">Every recipe and sub-recipe in this packet, longest first. Times are the recipe&apos;s prep plus cook time.{standardBatch ? " Amounts are one standard batch." : ""}</p>
      <div className="mt-3 overflow-x-auto print:overflow-visible">
        <table className={table} aria-label="Make-ahead list">
          <thead><tr><th scope="col">Recipe</th><th scope="col">Station</th><th scope="col" className={number}>Makes</th><th scope="col" className={number}>Time</th><th scope="col">Holds</th></tr></thead>
          <tbody>{makeAhead.timed.map(row)}{makeAhead.missingTime.map(row)}</tbody>
        </table>
      </div>
      {makeAhead.missingTime.length > 0 && <p className="mt-2 text-xs text-zinc-700">{makeAhead.missingTime.length} {makeAhead.missingTime.length === 1 ? "recipe has" : "recipes have"} no prep or cook time. Add {makeAhead.missingTime.length === 1 ? "it" : "them"} on the recipe so this list can order {makeAhead.missingTime.length === 1 ? "it" : "them"}.</p>}

      <h3 className="mt-6 border-b border-zinc-300 pb-1 font-display text-xl text-ink">Station index</h3>
      <div className="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-2 print:grid-cols-2" aria-label="Station index">
        {stations.map((g) => <div key={g.station} className="break-inside-avoid">
          <p className="text-sm font-semibold text-ink">{g.station}</p>
          <ul className="text-sm">{g.recipes.map((r) => <li key={r.id} className="flex justify-between gap-3 border-b border-dotted border-zinc-300 py-0.5"><span>{r.name}{r.subRecipe ? " (sub-recipe)" : ""}</span><span className="tabular-nums">{makes(r)}</span></li>)}</ul>
        </div>)}
      </div>
      {orderGuideHref && <p className="no-print mt-4 text-sm"><Link href={orderGuideHref} className="text-action underline">Order guide by vendor</Link> (rounded to cases or packs, after on-hand counts).</p>}
    </section>

    {orderGuide && orderGuide.groups.length > 0 && <section className={sheet} aria-labelledby={`${idPrefix}-order`}>
      <Header id={`${idPrefix}-order`} title="Order list by vendor" eventLabel={eventLabel} />
      <p className="text-sm text-zinc-700">What to buy for this packet, rounded up to whole cases or packs. Nothing on hand is taken off: check the walk-in first.</p>
      {orderGuide.warnings.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-zinc-700">{orderGuide.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      {orderGuide.groups.map((g) => {
        const vendor = g.vendorName === "Unassigned" ? "No vendor set" : g.vendorName;
        return <div key={g.vendorName} className="mt-3 overflow-x-auto print:overflow-visible">
          <table className={table} aria-label={`Order from ${vendor === "No vendor set" ? "no vendor set" : vendor}`}>
            <thead>
              <tr><th scope="colgroup" colSpan={4} className="bg-zinc-100">{vendor}</th></tr>
              <tr><th scope="col">Ingredient</th><th scope="col" className={number}>Need</th><th scope="col">Pack</th><th scope="col" className={number}>Order</th></tr>
            </thead>
            <tbody>{g.rows.map((r) => <tr key={r.itemId}>
              <th scope="row" className="font-normal">{r.name}</th>
              <td className={number}>{num(r.rawNeed)} {unitLabel(r.unit)}</td>
              <td className="text-xs">{r.packLabel ?? "No pack size set"}</td>
              <td className={`${number} font-semibold`}>{r.packCount != null ? `${num(r.packCount)} × ${r.packLabel}` : `${num(r.orderQty)} ${unitLabel(r.unit)}`}</td>
            </tr>)}</tbody>
          </table>
        </div>;
      })}
    </section>}
  </>;
}
