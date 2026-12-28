"use client";

import { useMemo, useRef, type ReactNode } from "react";
import { AllergenSuggestions } from "@/components/AllergenSuggestions";
import { ValueBars } from "@/components/Bars";
import { ComboPicker } from "@/components/ComboPicker";
import { CostIntegrityBanner } from "@/components/CostAudit";
import { InspectorLink } from "@/components/InspectorLink";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useWorkspaceUrl } from "@/components/useWorkspaceUrl";
import { Button, cn, EmptyState, Input, LinkButton, Notice, Select, TableScroll, TwoPane } from "@/components/ui";
import type { CostLine } from "@/lib/recipes/cost-lines";
import { money, pct, unitMoney } from "@/lib/recipes/costing";
import type { LikelyMissing } from "@/lib/recipes/allergen-suggestions";
import { categoryLabel } from "@/lib/recipes/recipe-categories";
import type { RecipeProblem } from "@/lib/recipes/recipe-problems";

// Costing and checks (including nested sub-recipes) are done on the server; this island
// only filters and shows them, so it ships numbers already reduced per recipe.
export type RecipeRow = {
  id: string;
  name: string;
  prodCode: string;
  repeated: string | null; // last-updated date, when another recipe has the same name
  station: string | null;
  category: string;
  cost: number;
  perUnit: number;
  costUnit: string;
  yieldText: string;
  menuPrice: number | null;
  fcp: number | null;
  unpriced: number; // ingredients in the tree with no price on file
  stale: number; // priced ingredients not re-costed within the window
  complete: boolean; // shared cost-completeness rule (buildCostStatus)
  problems: RecipeProblem[]; // worst first
  allergens: LikelyMissing[];
  madeOf: CostLine[];
};

// Rows drawn at first and per "Show more". Search, filters and sorting always cover every recipe.
const PAGE = 75;
const SHOW = [{ value: "all", label: "All" }, { value: "work", label: "Needs work" }, { value: "ready", label: "Ready" }] as const;
type Show = typeof SHOW[number]["value"];

const isLow = (row: RecipeRow) => row.problems.some((problem) => problem.key === "protein");
const each = (row: RecipeRow) => row.costUnit === "each" ? "each" : `per ${row.costUnit}`;
const costText = (row: RecipeRow) => row.complete ? `${unitMoney(row.perUnit)} ${each(row)}` : "Incomplete";
const tone = (problem: RecipeProblem) => problem.key === "allergen" ? "danger" as const : "warn" as const;

export function RecipesTable({ rows, gaps, canEdit, children }: { rows: RecipeRow[]; gaps: { unpriced: string[]; stale: string[] }; canEdit: boolean; children: ReactNode }) {
  const { params, update } = useWorkspaceUrl();
  const query = params.get("q") ?? "";
  const requested = params.get("category"), category = requested === null ? null : categoryLabel(requested);
  const sort = params.get("sort") ?? "category";
  const requestedPrice = params.get("price") ?? "all";
  const price = ["missing", "stale", "current"].includes(requestedPrice) ? requestedPrice : "all";
  const only: Show = SHOW.find((option) => option.value === params.get("only"))?.value ?? "all";
  const panel = useRef<HTMLDivElement>(null);
  const setQuery = (value: string) => update({ q: value || null, show: null }, true);
  const setCategory = (value: string | null) => update({ category: value, show: null });

  // Built from the data, so an old category can still be found until it's merged on Cleanup.
  const categories = useMemo(() => {
    const counts = new Map<string, number>(category ? [[category, 0]] : []);
    for (const row of rows) { const name = categoryLabel(row.category); counts.set(name, (counts.get(name) ?? 0) + 1); }
    return [{ id: "", label: "All categories", meta: String(rows.length) },
      ...[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => ({ id: name, label: name, meta: String(count) }))];
  }, [rows, category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (only !== "all" && (only === "work") !== r.problems.length > 0) return false;
      if (category && categoryLabel(r.category) !== category) return false;
      if (price === "missing" && r.unpriced === 0 && r.complete) return false;
      if (price === "stale" && r.stale === 0) return false;
      if (price === "current" && (r.unpriced > 0 || r.stale > 0 || !r.complete)) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        categoryLabel(r.category).toLowerCase().includes(q) ||
        (r.station ?? "").toLowerCase().includes(q) ||
        r.prodCode.toLowerCase() === q
      );
    }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "cost" ? b.cost - a.cost || a.name.localeCompare(b.name)
      : categoryLabel(a.category).localeCompare(categoryLabel(b.category)) || a.name.localeCompare(b.name));
  }, [rows, query, category, sort, price, only]);
  const shown = filtered.slice(0, Math.max(PAGE, Number(params.get("show")) || 0));
  const more = Math.min(PAGE, filtered.length - shown.length);
  const menuPrices = filtered.some((row) => row.menuPrice);
  const picked = params.get("pick");
  const current = filtered.find((row) => row.id === picked) ?? filtered[0];

  function pick(id: string) {
    update({ pick: id }, true);
    // Below the list on a small screen, so bring it into view.
    if ((panel.current?.getBoundingClientRect().top ?? 0) > window.innerHeight - 120) panel.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <TwoPane panelLabel="Selected recipe" panel={<div ref={panel} className="scroll-mt-20">{current
      ? <RecipePanel key={current.id} row={current} canEdit={canEdit} />
      : <p className="text-muted">{rows.length ? "Pick a recipe to see its cost and what it’s made of." : "Your recipes will show up here."}</p>}</div>}>
      {children}
      <div className="recipe-catalog">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${rows.length} recipes`} aria-label="Search recipes" className="min-w-0 flex-1 basis-64" />
          <SegmentedControl label="Show" options={[...SHOW]} value={only} onChange={(value) => update({ only: value === "all" ? null : value, show: null })} />
        </div>
        <div className="recipe-catalog-toolbar mb-4 flex flex-wrap items-end gap-3">
          <div className="recipe-catalog-category grid flex-1 basis-44 gap-1 text-sm text-muted"><span aria-hidden>Category</span>
            <ComboPicker browse name="recipe-category" ariaLabel="Filter by category" options={categories} defaultId={category ?? ""} valueId={category ?? ""} onSelect={option => setCategory(option?.id || null)} />
          </div>
          <label className="grid flex-1 basis-36 gap-1 text-sm text-muted">Prices
            <Select aria-label="Filter by price status" value={price} onChange={event => update({ price: event.target.value === "all" ? null : event.target.value, show: null })}>
              <option value="all">All prices</option><option value="missing">Missing prices</option><option value="stale">Old prices</option><option value="current">Current prices</option>
            </Select>
          </label>
          <label className="grid flex-1 basis-36 gap-1 text-sm text-muted">Sort by
            <Select aria-label="Sort recipes" value={sort} onChange={event => update({ sort: event.target.value === "category" ? null : event.target.value })}>
              <option value="category">Category</option><option value="name">Name</option><option value="cost">Highest batch cost</option>
            </Select>
          </label>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted">{filtered.length} of {rows.length} recipes{more > 0 ? `, showing the first ${shown.length}` : ""}</p>
          {(query || category || price !== "all" || only !== "all") && <Button variant="secondary" onClick={() => update({ q: null, category: null, price: null, only: null, show: null })}>Reset filters</Button>}
        </div>
        {/* One table for every screen: on a phone each row becomes a card with its labels. The roles keep it a table for screen readers either way. */}
        <TableScroll aria-label="Recipe costs" className="recipe-list">
          <table role="table" className="block w-full table-auto text-[15px] md:table">
            <thead role="rowgroup" className="hidden text-left md:table-header-group">
              <tr role="row">
                <th role="columnheader" className="w-[34%] px-3">Recipe</th>
                <th role="columnheader" className="w-[17%] px-3">Category</th>
                <th role="columnheader" className="w-[27%] px-3">Needs work</th>
                <th role="columnheader" className="px-3 text-right">Cost</th>
                {menuPrices && <th role="columnheader" className="whitespace-nowrap px-3 text-right">Food %</th>}
              </tr>
            </thead>
            <tbody role="rowgroup" className="block divide-y divide-line md:table-row-group">
              {filtered.length === 0 && (
                <tr role="row" className="block md:table-row">
                  <td role="cell" colSpan={menuPrices ? 5 : 4} className="block py-6 md:table-cell">
                    <EmptyState title={rows.length === 0 ? "No recipes yet" : "No recipes match"} hint={rows.length === 0 ? "Paste one in, or start a new recipe." : "Try a shorter word, or reset the filters."} />
                  </td>
                </tr>
              )}
              {shown.map((r) => {
                const problem = r.problems[0], on = r.id === current?.id;
                return <tr key={r.id} role="row" aria-selected={on} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3 hover:bg-panel md:table-row">
                  <th role="rowheader" scope="row" className="min-w-0 basis-full text-left font-normal md:px-3">
                    <button type="button" aria-pressed={on} onClick={() => pick(r.id)} className="min-h-11 w-full text-left font-medium [overflow-wrap:anywhere]">{r.name}
                      {(r.repeated || r.station) && <span className="block text-[13px] font-normal text-muted">{r.repeated ? `${r.station || "No station"}, ${r.prodCode}, updated ${r.repeated}` : r.station}</span>}
                    </button>
                  </th>
                  <Cell label="Category">{categoryLabel(r.category)}</Cell>
                  <Cell label="Needs work" hide={!problem} className={cn("md:text-left", problem?.key === "allergen" ? "text-danger" : "text-warn")}>{problem?.label}</Cell>
                  <Cell label="Cost" className={cn("md:text-right", !r.complete && "text-warn")}>{costText(r)}{r.complete && isLow(r) && <span className="block text-[13px] text-warn">may be low</span>}</Cell>
                  {menuPrices && <Cell label="Food cost" hide={r.fcp == null} className={cn("whitespace-nowrap md:text-right", r.fcp != null && r.fcp > 30 && (r.fcp > 38 ? "font-semibold text-danger" : "text-warn"))}>{r.fcp != null && pct(r.fcp)}</Cell>}
                </tr>;
              })}
            </tbody>
          </table>
        </TableScroll>
        {more > 0 && <div className="mt-3 text-center"><Button type="button" variant="secondary" onClick={() => update({ show: String(shown.length + PAGE) }, true)}>Show {more} more</Button></div>}
        {menuPrices && <p className="mt-4 text-sm text-muted">Food cost is on target up to 30%, worth a look from 30 to 38%, and high above 38%.</p>}
        <div className="mt-6"><CostIntegrityBanner compact scope="in recipes" unpriced={gaps.unpriced} stale={gaps.stale} /></div>
      </div>
    </TwoPane>
  );
}

function Cell({ label, hide = false, className, children }: { label: string; hide?: boolean; className?: string; children: ReactNode }) {
  return <td role="cell" className={cn("basis-[calc(50%-0.5rem)] md:table-cell md:px-3", hide && "hidden", className)}>
    <span className="block text-[13px] text-muted md:hidden">{label}</span>{children}
  </td>;
}

function RecipePanel({ row, canEdit }: { row: RecipeRow; canEdit: boolean }) {
  return <>
    <p className="text-muted">{categoryLabel(row.category)}{row.station && ` for ${row.station}`}</p>
    <h2 className="mt-0.5 text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] [overflow-wrap:anywhere]">{row.name}</h2>
    <p className={cn("mt-4 text-[34px] font-semibold leading-tight tracking-[-0.035em]", !row.complete && "text-warn")}>{costText(row)}</p>
    {row.complete && isLow(row) && <p className="text-warn">This cost may be low.</p>}
    <dl className="mt-4 text-[15px]">
      {row.complete && <Fact label={`Batch of ${row.yieldText}`}>{money(row.cost)}</Fact>}
      {row.menuPrice != null && row.menuPrice > 0 && <Fact label="Menu price">{unitMoney(row.menuPrice)}</Fact>}
      {row.fcp != null && <Fact label="Food cost">{pct(row.fcp)}</Fact>}
    </dl>
    {row.problems.length > 0 && <div className="mt-5 space-y-3">{row.problems.map((problem) => <Notice key={problem.key} kind={tone(problem)} title={problem.label}>
      <p className="mt-1">{problem.why}</p>
      {problem.key === "allergen" && canEdit && <div className="mt-3"><AllergenSuggestions rows={row.allergens} canEdit /></div>}
    </Notice>)}</div>}
    {row.madeOf.length > 0 && <><h3 className="mb-2 mt-7 text-base font-semibold">What it’s made of</h3>
      <ValueBars label={`Cost of ${row.name} by ingredient`} rows={row.madeOf} format={(value) => money(value)} /></>}
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <LinkButton href={`/recipes/${row.id}`} variant="secondary">Open recipe</LinkButton>
      <InspectorLink kind="recipe" id={row.id} className="inline-flex min-h-11 items-center px-2 text-data underline underline-offset-4">Quick look</InspectorLink>
    </div>
  </>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-4 border-t border-line-strong py-2.5"><dt className="text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>;
}
