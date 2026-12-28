"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AllergenSuggestions } from "@/components/AllergenSuggestions";
import { FoodCostBar, ValueBars } from "@/components/Bars";
import { InspectorLink } from "@/components/InspectorLink";
import { useWorkspaceUrl } from "@/components/useWorkspaceUrl";
import { Button, KeyFigures, Notice, TableScroll } from "@/components/ui";
import { WhatIfSlider } from "@/components/WhatIfSlider";
import { livePlate, eventNumbers, priceRange } from "@/lib/menus/event-numbers";
import type { CustomMenuStyle } from "@/lib/menus/custom-menu";
import type { DishValues } from "@/lib/menus/custom-menu-dish";
import type { LikelyMissing } from "@/lib/recipes/allergen-suggestions";
import { money, pct } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { removeCustomMenuItem, saveMenuPrice } from "./actions";
import type { CustomMenuIngredientOption, CustomMenuRecipeOption } from "./CustomMenuForms";
import { DishEditForm } from "./DishEditForm";
import { DishSaveStatus, useDish, useDishRefreshing, useDishValues } from "./DishSaves";
import { MarginPlot, type PlotDish } from "./MarginPlot";
import { SectionMoves } from "./SectionMoves";

export type EventDish = {
  id: string; title: string; section: string; kind: "recipe" | "item"; refId: string;
  /** The recipe or ingredient behind a renamed dish. */
  source: string | null;
  description: string | null; allergens: string; needs: string | null; issue: string | null;
  portionQty: number | null; portionUnit: string | null; portionCost: number | null; portionComplete: boolean; recipePrice: number | null;
  /** Per guest and ticketed: what one guest costs, and the amounts behind it. */
  guestCost: number | null; amount: string | null; batches: string | null; cost: string | null;
  saved: DishValues; recipe: CustomMenuRecipeOption | null; item: CustomMenuIngredientOption | null;
};
type Menu = { id: string; style: CustomMenuStyle; targetFcp: number; guestCount: number; pricePerGuest: number | null };
type Board = { menu: Menu; dishes: EventDish[]; canEdit: boolean; chosen: EventDish | undefined; choose: (id: string) => void; tests: Record<string, number>; test: (values: Record<string, number>) => void };
const BoardContext = createContext<Board | null>(null);
const useBoard = () => useContext(BoardContext)!;
const whole = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const priceText = (value: number) => Number.isInteger(value) ? `$${value}` : money(value);

export function EventBoard({ menu, dishes, canEdit, children }: { menu: Menu; dishes: EventDish[]; canEdit: boolean; children: ReactNode }) {
  const { params, update } = useWorkspaceUrl();
  const [tests, test] = useState<Record<string, number>>({});
  const [choice, choose] = useState(() => params.get("dish")), refreshing = useDishRefreshing();
  const chosen = dishes.find((dish) => dish.id === choice) ?? dishes[0];
  useEffect(() => { if (choice && !refreshing && params.get("dish") !== choice) update({ dish: choice }, true); });
  return <BoardContext value={{ menu, dishes, canEdit, chosen, choose, tests, test }}>{children}</BoardContext>;
}

/** Every dish at today's numbers, with typing and any price being tried. */
function useLive() {
  const { dishes, tests } = useBoard();
  return useDishValues(dishes).map(({ dish, values }) => {
    const plate = livePlate(dish, values), price = tests[dish.id] ?? plate.price;
    const margin = plate.cost != null && price ? price - plate.cost : null;
    return { dish, values, ...plate, listed: plate.price, price, margin, foodCost: plate.cost != null && price ? plate.cost / price * 100 : null };
  });
}

/** The name in a dish list. Choosing it fills the panel. */
export function DishPick({ id }: { id: string }) {
  const { dishes, chosen, choose } = useBoard();
  const dish = dishes.find((row) => row.id === id);
  if (!dish) return null;
  return <>
    <button type="button" aria-pressed={chosen?.id === id} onClick={() => choose(id)} className="min-h-11 w-full text-left font-medium [overflow-wrap:anywhere]">{dish.title}</button>
    {dish.issue && <p className="pb-1.5 text-[13px] text-warn">{dish.issue}</p>}
    <DishSaveStatus id={id} />
  </>;
}

// --- À la carte: orders, price, cost, food cost and total margin ----------

export function EventFigures() {
  const { menu, tests, test } = useBoard();
  const rows = useLive(), numbers = eventNumbers(rows);
  const priced = rows.filter((row) => row.foodCost != null), over = priced.filter((row) => row.foodCost! > menu.targetFcp).length;
  const estimate = rows.some((row) => (row.orders ?? 0) > 0 && !row.dish.portionComplete);
  const unpriced = rows.filter((row) => (row.orders ?? 0) > 0 && !row.price).length;
  return <div className="my-6">
    <KeyFigures figures={numbers.orders > 0 ? [
      { label: "Gross margin", value: numbers.margin == null ? "Not yet" : whole(numbers.margin) },
      { label: "Sales", value: numbers.sales == null ? "Not yet" : whole(numbers.sales) },
      { label: `Food cost, target ${pct(menu.targetFcp).replace(".0%", "%")}`, value: estimate || numbers.foodCost == null ? "Not yet" : pct(numbers.foodCost) },
      { label: "Orders", value: numbers.orders.toLocaleString("en-US") },
    ] : [
      { label: "Dishes priced", value: `${priced.length} of ${rows.length}` },
      { label: `Over ${pct(menu.targetFcp).replace(".0%", "%")} food cost`, value: String(over) },
    ]} />
    <p className="mt-3 text-sm text-muted">
      {Object.keys(tests).length > 0 ? <>You’re trying prices, so these figures aren’t saved. <button type="button" className="text-data underline underline-offset-4" onClick={() => test({})}>Reset prices</button></>
        : numbers.orders === 0 ? "Add expected orders to your dishes to see sales, margin and food cost for the night."
        : unpriced ? `${unpriced} ${unpriced === 1 ? "dish with orders has" : "dishes with orders have"} no price, so sales and margin can’t be added up.`
        : estimate || numbers.cost == null ? "Some dishes with orders aren’t fully costed, so food cost waits until they are."
        : `Total food cost ${whole(numbers.cost)}. ${over === 0 ? "No dish is" : `${over} ${over === 1 ? "dish is" : "dishes are"}`} over target.`}
    </p>
  </div>;
}

export function EventTable({ sections }: { sections: string[] }) {
  const { menu, canEdit, chosen } = useBoard();
  const rows = useLive();
  if (!rows.length) return <p className="border-t border-line py-6 text-muted">Add your first dish below. Its plate cost shows straight away.</p>;
  return <TableScroll aria-label="Dishes">
    <table className="event-table w-full min-w-[640px] text-sm">
      <thead><tr><th scope="col" className="w-[30%] text-left">Dish</th><th scope="col">Orders</th><th scope="col">Price</th><th scope="col">Cost</th><th scope="col" className="w-[24%] text-left">Food cost</th><th scope="col">Margin</th></tr></thead>
      {sections.map((name) => <tbody key={name}>
        <tr className="event-section"><th scope="rowgroup" colSpan={6}><span className="flex items-center justify-between gap-3"><span>{name}</span>
          {canEdit && sections.length > 1 && <SectionMoves customMenuId={menu.id} section={name} first={name === sections[0]} last={name === sections.at(-1)} />}</span></th></tr>
        {rows.filter((row) => row.dish.section === name).map((row) => <tr key={row.dish.id} aria-selected={row.dish.id === chosen?.id}>
          <th scope="row"><DishPick id={row.dish.id} /></th>
          <td>{row.orders ? row.orders.toLocaleString("en-US") : <span className="text-muted">None yet</span>}</td>
          <td>{row.price ? priceText(row.price) : <span className="text-warn">No price</span>}</td>
          <td>{row.cost == null ? row.waiting ? "After saving" : <span className="text-warn">Unknown</span> : money(row.cost)}{row.cost != null && !row.dish.portionComplete && <span className="block text-[13px] text-warn">Estimate</span>}</td>
          <td className="text-left"><FoodCostBar percent={row.foodCost} target={menu.targetFcp} missing={row.cost == null ? "Not costed" : "No price"} /></td>
          <td>{row.margin == null || !row.orders ? "" : whole(row.margin * row.orders)}</td>
        </tr>)}
      </tbody>)}
    </table>
  </TableScroll>;
}

function AlaCartePanel() {
  const { menu, canEdit, chosen, choose, tests, test } = useBoard();
  const rows = useLive();
  const current = rows.find((row) => row.dish.id === chosen?.id);
  const points: PlotDish[] = rows.filter((row) => (row.orders ?? 0) > 0 && row.margin != null)
    .map((row) => ({ id: row.dish.id, name: row.dish.title, orders: row.orders!, margin: row.margin!, over: row.foodCost! > menu.targetFcp }));
  const numbers = eventNumbers(rows);
  return <>
    <h2 className="text-lg font-semibold tracking-[-0.02em]">What sells against what it earns</h2>
    {points.length > 1 ? <MarginPlot dishes={points} target={menu.targetFcp} chosen={chosen?.id ?? null} onChoose={choose} averageOrders={numbers.averageOrders} averageMargin={numbers.averageMargin} />
      : <p className="mt-1 text-muted">Add expected orders and prices to two dishes or more and they’ll plot here.</p>}
    {current && <PriceTester key={current.dish.id} row={current} canEdit={canEdit} tested={tests[current.dish.id]} anyTests={Object.keys(tests).length > 0}
      onTry={(price) => test({ ...tests, [current.dish.id]: price })} onReset={() => test({})} onSaved={() => { const { [current.dish.id]: _done, ...rest } = tests; void _done; test(rest); }} />}
  </>;
}

function PriceTester({ row, tested, anyTests, canEdit, onTry, onReset, onSaved }: {
  row: ReturnType<typeof useLive>[number]; tested: number | undefined; anyTests: boolean; canEdit: boolean; onTry: (price: number) => void; onReset: () => void; onSaved: () => void;
}) {
  const edit = useDish(row.dish.id, row.dish.saved);
  if (!row.listed || row.cost == null) return <p className="mt-6 rounded-xl border border-line-strong bg-surface px-[22px] py-5 text-muted">{row.cost == null ? `${row.dish.title} can’t be costed yet, so there’s no price to try.` : `Give ${row.dish.title} a price and you can try others here.`}</p>;
  const { min, max } = priceRange(row.listed), change = tested == null ? 0 : (tested - row.listed) * (row.orders ?? 0);
  return <div className="mt-6"><WhatIfSlider label={`Try a price for ${row.dish.title}`} value={tested ?? row.listed} min={min} max={max} format={priceText} onChange={onTry}>
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <span role="status">{pct(row.foodCost)} food cost, <strong className="font-semibold">{tested == null || tested === row.listed ? "no change" : !row.orders ? `${money(row.margin)} margin a plate` : `${change > 0 ? "+" : "−"}${whole(Math.abs(change))} for the event`}</strong></span>
      <span className="flex flex-wrap gap-2">
        {canEdit && tested != null && tested !== row.listed && <Button type="button" onClick={() => { edit.saveNow({ menuPrice: String(tested) }); onSaved(); }}>Save {priceText(tested)} price</Button>}
        {anyTests && <Button type="button" variant="secondary" onClick={onReset}>Reset prices</Button>}
      </span>
    </div>
    <p className="mt-1.5 text-[13px] text-muted">Assumes the order count stays the same.{canEdit && " Nothing changes until you save the price."}</p>
  </WhatIfSlider></div>;
}

// --- Per guest and ticketed: cost per guest by dish, and one price for everyone ---

function GuestPanel({ guestCost, complete }: { guestCost: number | null; complete: boolean }) {
  const { menu, dishes, canEdit } = useBoard();
  const ticketed = menu.style === "TICKETED", noun = ticketed ? "ticket" : "guest";
  const [tested, setTested] = useState<number | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | string>("idle");
  const rows = dishes.filter((dish) => dish.guestCost != null).map((dish) => ({ id: dish.id, name: dish.title, value: dish.guestCost! })).sort((a, b) => b.value - a.value);
  const suggested = guestCost != null && menu.targetFcp > 0 ? Math.ceil(guestCost / (menu.targetFcp / 100) - 1e-9) : null;
  const listed = menu.pricePerGuest || suggested, price = tested ?? listed;
  const range = listed ? priceRange(listed) : null;
  async function save() {
    if (tested == null) return;
    setSaving("saving");
    const reply = await saveMenuPrice({ id: menu.id, price: tested }).catch(() => ({ error: "Couldn’t save. Check your connection, then try again." }));
    setSaving(reply.error || "idle"); if (!reply.error) setTested(null);
  }
  return <>
    <h2 className="text-lg font-semibold tracking-[-0.02em]">Cost per guest by dish</h2>
    {rows.length ? <div className="mt-2"><ValueBars label="Cost per guest by dish" rows={rows} format={(value) => money(value)} /></div> : <p className="mt-1 text-muted">Shown once a dish has a portion and a price for its ingredients.</p>}
    {ticketed && rows.length > 0 && <p className="mt-2 text-[13px] text-muted">A guest gets every included dish and one pick from each choice.</p>}
    {range && price != null && guestCost != null && complete ? <div className="mt-6"><WhatIfSlider label={ticketed ? "Try a ticket price" : "Try a price per guest"} value={price} min={range.min} max={range.max} format={priceText} onChange={setTested}>
      <p role="status">{pct(guestCost / price * 100)} food cost{ticketed && " on the costliest picks"}, <strong className="font-semibold">{money(price - guestCost)} margin a {noun}</strong>{menu.guestCount > 0 && <>, {whole((price - guestCost) * menu.guestCount)} for {menu.guestCount.toLocaleString("en-US")} guests</>}</p>
      {!menu.pricePerGuest && <p className="mt-1 text-[13px] text-muted">No price is set yet. This starts at the price that meets your {pct(menu.targetFcp)} target.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {canEdit && tested != null && tested !== menu.pricePerGuest && <Button type="button" onClick={save} disabled={saving === "saving"}>{saving === "saving" ? "Saving…" : `Save ${priceText(tested)} price`}</Button>}
        {tested != null && <Button type="button" variant="secondary" onClick={() => { setTested(null); setSaving("idle"); }}>Reset price</Button>}
      </div>
      {saving !== "idle" && saving !== "saving" && <p role="alert" className="mt-2 text-sm text-danger">{saving}</p>}
      <p className="mt-1.5 text-[13px] text-muted">Assumes the guest count stays the same.{canEdit && " Nothing changes until you save the price."}</p>
    </WhatIfSlider></div> : <p className="mt-6 rounded-xl border border-line-strong bg-surface px-[22px] py-5 text-muted">Once every dish is fully costed, you can try prices here.</p>}
  </>;
}

// --- The chosen dish --------------------------------------------------------

export function EventPanel({ guestCost, complete }: { guestCost: number | null; complete: boolean }) {
  const { menu, chosen } = useBoard();
  return <>
    {menu.style === "A_LA_CARTE" ? <AlaCartePanel /> : <GuestPanel guestCost={guestCost} complete={complete} />}
    {chosen && <DishDetails key={chosen.id} />}
  </>;
}

function DishDetails() {
  const { menu, canEdit, chosen } = useBoard();
  const live = useLive().find((row) => row.dish.id === chosen!.id)!;
  const dish = chosen!, priced = menu.style === "A_LA_CARTE" || live.values.role === "EXTRA";
  const facts: [string, ReactNode][] = [
    ...(dish.source ? [[dish.kind === "item" ? "Ingredient" : "Recipe", dish.source] as [string, ReactNode]] : []),
    ["Portion", live.values.portionQty ? `${live.values.portionQty} ${unitLabel(live.values.portionUnit || dish.portionUnit || "")}` : "Not set"],
    ["Plate cost", live.cost == null ? "Unknown" : money(live.cost)],
    ...(priced ? [["Margin a plate", live.margin == null ? "Needs a price" : money(live.margin)], [`Price at ${pct(menu.targetFcp)} food cost`, live.cost == null ? "Unknown" : money(live.cost / (menu.targetFcp / 100))]] as [string, ReactNode][] : []),
    ...(dish.amount ? [["Amount to make", dish.amount] as [string, ReactNode]] : []), ...(dish.batches ? [["Batches", dish.batches] as [string, ReactNode]] : []),
    ["Allergens", dish.allergens],
  ];
  return <section aria-label="Selected dish" className="mt-8">
    <h2 className="text-lg font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]"><InspectorLink kind={dish.kind} id={dish.refId} className="underline decoration-line-strong underline-offset-4 hover:decoration-data">{dish.title}</InspectorLink></h2>
    {dish.description && <p className="mt-1 text-muted">{dish.description}</p>}
    <dl className="mt-3 text-[15px]">{facts.map(([label, value]) => <div key={label} className="flex justify-between gap-4 border-t border-line-strong py-2.5"><dt className="shrink-0 text-muted">{label}</dt><dd className="min-w-0 text-right [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
    {canEdit && <div className="mt-6 border-t border-line-strong pt-5">
      <div className="mb-3 flex min-h-6 items-center justify-between gap-3"><h3 className="text-base font-semibold">Edit dish</h3><DishSaveStatus id={dish.id} /></div>
      <DishEditForm id={dish.id} saved={dish.saved} recipe={dish.recipe} item={dish.item} portionUnit={dish.portionUnit} recipePrice={dish.recipePrice} guestCount={menu.guestCount} style={menu.style} />
      <form action={removeCustomMenuItem} className="mt-3"><input type="hidden" name="id" value={dish.id} /><input type="hidden" name="customMenuId" value={menu.id} /><button className="min-h-11 text-sm text-danger underline underline-offset-4">Remove from menu</button></form>
    </div>}
  </section>;
}

/** "Two dishes are missing allergens", what each one needs, and the one-tag buttons. */
export function MissingAllergens({ rows, canEdit }: { rows: LikelyMissing[]; canEdit: boolean }) {
  const { dishes, choose } = useBoard();
  const affected = dishes.filter((dish) => dish.needs);
  const [open, setOpen] = useState(false);
  if (!affected.length) return null;
  return <Notice kind="danger" title={affected.length === 1 ? "One dish is likely missing allergens." : `${affected.length} dishes are likely missing allergens.`} className="mt-5">
    {affected.map((dish, i) => <span key={dish.id}>{i > 0 && " "}<button type="button" onClick={() => choose(dish.id)} className="text-left underline decoration-line-strong underline-offset-4 hover:decoration-data">{dish.title}</button> needs {dish.needs}.</span>)}
    {rows.length > 0 && <div className="mt-2">
      <Button type="button" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide tags" : canEdit ? "Fix tags" : "See why"}</Button>
      <div hidden={!open} className="mt-3"><AllergenSuggestions rows={rows} canEdit={canEdit} /></div>
    </div>}
  </Notice>;
}
