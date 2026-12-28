"use client";

import { useMemo, type ReactNode } from "react";
import { ComboPicker } from "@/components/ComboPicker";
import { InspectorLink } from "@/components/InspectorLink";
import { useWorkspaceUrl } from "@/components/useWorkspaceUrl";
import { Badge, Button, Select, TableScroll } from "@/components/ui";
import { CostIntegrityBanner } from "@/components/CostAudit";
import { money, pct, unitMoney } from "@/lib/recipes/costing";

// Costing (including nested sub-recipes) is done on the server; this island
// only filters/renders, so it ships numbers already reduced per recipe.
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
  menuPrice: number | null;
  fcp: number | null;
  unpriced: number; // ingredients in the tree with no price on file
  stale: number; // priced ingredients not re-costed within the window
  complete: boolean; // shared cost-completeness rule (buildCostStatus)
  blockers: string[];
};

// Rows drawn at first and per "Show more". Search, filters and sorting always cover every recipe.
const PAGE = 75;

export function RecipesTable({ rows, gaps }: { rows: RecipeRow[]; gaps: { unpriced: string[]; stale: string[] } }) {
  const { params, update } = useWorkspaceUrl();
  const query = params.get("q") ?? "";
  const category = params.get("category");
  const sort = params.get("sort") ?? "category";
  const requestedPrice = params.get("price") ?? "all";
  const price = ["missing", "stale", "current"].includes(requestedPrice) ? requestedPrice : "all";
  const setQuery = (value: string) => update({ q: value || null, show: null });
  const setCategory = (value: string | null) => update({ category: value, show: null });

  // Built from the data, so an old category can still be found until it's merged on Cleanup.
  const categories = useMemo(() => {
    const counts = new Map<string, number>(category ? [[category, 0]] : []);
    for (const row of rows) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
    return [{ id: "", label: "All categories", meta: String(rows.length) },
      ...[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => ({ id: name, label: name, meta: String(count) }))];
  }, [rows, category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (category && r.category !== category) return false;
      if (price === "missing" && r.unpriced === 0 && r.complete) return false;
      if (price === "stale" && r.stale === 0) return false;
      if (price === "current" && (r.unpriced > 0 || r.stale > 0 || !r.complete)) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.station ?? "").toLowerCase().includes(q) ||
        r.prodCode.toLowerCase() === q
      );
    }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "cost" ? b.cost - a.cost || a.name.localeCompare(b.name) : a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }, [rows, query, category, sort, price]);
  const shown = filtered.slice(0, Math.max(PAGE, Number(params.get("show")) || 0));
  const more = Math.min(PAGE, filtered.length - shown.length);
  const menuPrices = filtered.some((row) => row.menuPrice);

  return (
    <div className="recipe-catalog">
      <CostIntegrityBanner compact scope="in recipes" unpriced={gaps.unpriced} stale={gaps.stale} />
      {/* Filter controls */}
      <div className="mb-4 space-y-3">
        <div className="recipe-catalog-toolbar flex flex-wrap items-end gap-3">
        <div className="relative min-w-0 flex-1 basis-64">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name, category, station…"
            aria-label="Filter recipes"
            className="w-full min-h-11 rounded-lg border border-field-line bg-canvas print:min-h-0 print:rounded-sm print:border-zinc-300 py-2 pl-9 pr-9 text-sm text-ink placeholder:text-zinc-500 focus:border-form-focus focus:outline-none focus:ring-1 focus:ring-form-focus"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-500 hover:text-ink"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4">
                <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>

        <div className="recipe-catalog-category grid gap-1 text-xs text-zinc-500"><span aria-hidden>Category</span>
          <ComboPicker browse name="recipe-category" ariaLabel="Filter by category" options={categories} defaultId={category ?? ""} valueId={category ?? ""} onSelect={option => setCategory(option?.id || null)} />
        </div>
        <label className="grid gap-1 text-xs text-zinc-500">Price status
          <Select aria-label="Filter by price status" value={price} onChange={event => update({ price: event.target.value === "all" ? null : event.target.value, show: null })}>
            <option value="all">All prices</option><option value="missing">Missing prices</option><option value="stale">Stale prices</option><option value="current">Current prices</option>
          </Select>
        </label>
      <label className="grid gap-1 text-xs text-zinc-500">Sort recipes
        <select aria-label="Sort recipes" className="min-h-11 rounded-lg border border-field-line bg-canvas print:min-h-0 print:rounded-sm print:border-zinc-300 px-3 py-2 text-sm text-ink" value={sort} onChange={event => update({ sort: event.target.value === "category" ? null : event.target.value })}>
          <option value="category">Category</option><option value="name">Name</option><option value="cost">Highest batch cost</option>
        </select>
      </label>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm text-zinc-500">{filtered.length} of {rows.length} recipes{more > 0 ? ` · showing the first ${shown.length}` : ""}</p>
        {(query || category || price !== "all") && <Button variant="secondary" onClick={() => update({ q: null, category: null, price: null, show: null })}>Reset filters</Button>}
      </div>
      {/* One table for every screen: on a phone each row becomes a card with its labels. The roles keep it a table for screen readers either way. */}
      <div className="md:overflow-hidden md:rounded-lg md:border md:border-hairline md:bg-canvas">
        <TableScroll aria-label="Recipe costs">
          <table role="table" className="block w-full text-sm md:table">
            <thead role="rowgroup" className="hidden bg-zinc-50 text-left text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold md:table-header-group">
              <tr role="row">
                <th role="columnheader" className="px-3 py-1 font-medium">Recipe</th>
                <th role="columnheader" className="px-3 py-1 font-medium">Category</th>
                <th role="columnheader" className="px-3 py-1 font-medium">Price status</th>
                <th role="columnheader" className="px-3 py-1 text-right tabular-nums font-medium">Cost</th>
                <th role="columnheader" className="whitespace-nowrap px-3 py-1 text-right tabular-nums font-medium">Cost / yield unit</th>
                {menuPrices && <><th role="columnheader" className="px-3 py-1 text-right tabular-nums font-medium">Menu</th>
                <th role="columnheader" className="px-3 py-1 text-right tabular-nums font-medium">Food %</th></>}
              </tr>
            </thead>
            <tbody role="rowgroup" className="block divide-y divide-hairline md:table-row-group">
              {filtered.length === 0 && (
                <tr role="row" className="block md:table-row">
                  <td role="cell" colSpan={menuPrices ? 7 : 5} className="block px-4 py-8 text-center text-zinc-500 md:table-cell">
                    {rows.length === 0 ? "No recipes yet." : "No recipes match your filters."}
                  </td>
                </tr>
              )}
              {shown.map((r) => (
                <tr key={r.id} role="row" className="flex flex-wrap items-start gap-x-4 gap-y-2 py-4 hover:bg-zinc-50 md:table-row">
                  <td role="cell" className="min-w-0 basis-full md:px-3 md:py-1">
                    <InspectorLink kind="recipe" id={r.id} className="py-1 text-base font-medium text-ink underline decoration-hairline underline-offset-4 md:py-0 md:text-sm md:text-zinc-800 md:no-underline md:hover:underline">
                      {r.name}
                    </InspectorLink>
                    {r.repeated ? <span className="block text-xs text-zinc-500">{r.station || "No station"} · {r.prodCode} · updated {r.repeated}</span>
                      : r.station && <span className="block text-xs text-zinc-500 md:ml-2 md:inline">{r.station}</span>}
                  </td>
                  <td role="cell" className="md:px-3 md:py-1">
                    <Badge>{r.category}</Badge>
                  </td>
                  <td role="cell" className="md:whitespace-nowrap md:px-3 md:py-1"><RecipePriceStatus row={r} /></td>
                  <Amount label="Batch cost">{r.complete ? money(r.cost) : <span className="text-zinc-500" title={r.blockers.join("; ")}>—</span>}</Amount>
                  <Amount label="Cost / yield unit">{r.complete ? <>{unitMoney(r.perUnit)} / {r.costUnit}</> : <span className="text-zinc-500">—</span>}</Amount>
                  {menuPrices && <><Amount label="Menu price">{r.menuPrice ? money(r.menuPrice) : "—"}</Amount>
                  <Amount label="Food cost">
                    {r.fcp == null ? (
                      <span className="text-zinc-500">—</span>
                    ) : (
                      <Badge color={r.fcp <= 30 ? "green" : r.fcp <= 38 ? "amber" : "red"}>{pct(r.fcp)}</Badge>
                    )}
                  </Amount></>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
      {more > 0 && <div className="mt-3 text-center"><Button type="button" variant="secondary" onClick={() => update({ show: String(shown.length + PAGE) }, true)}>Show {more} more</Button></div>}
    </div>
  );
}

function Amount({ label, children }: { label: string; children: ReactNode }) {
  return <td role="cell" className="basis-[calc(50%-0.5rem)] tabular-nums text-zinc-600 md:whitespace-nowrap md:px-3 md:py-1 md:text-right">
    <span className="block text-zinc-500 md:hidden">{label}</span>{children}
  </td>;
}

function RecipePriceStatus({ row }: { row: RecipeRow }) {
  return <span className="inline-flex flex-wrap gap-1">
    {row.unpriced > 0 && <Badge color="amber">Missing {row.unpriced}</Badge>}
    {row.stale > 0 && <Badge color="amber">Stale {row.stale}</Badge>}
    {!row.complete && row.unpriced === 0 && <span title={row.blockers.join("; ")}><Badge color="amber">Incomplete: {row.blockers[0]?.toLowerCase()}</Badge></span>}
    {row.complete && row.unpriced === 0 && row.stale === 0 && <Badge color="green">Current prices</Badge>}
  </span>;
}
