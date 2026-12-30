"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { AllergenSuggestions } from "./AllergenSuggestions";
import { Button, Input, LinkButton } from "./ui";
import type { LikelyMissing } from "@/lib/recipes/allergen-suggestions";
import { costPerYieldUnit, costUnitLabel, foodCostPct, kitchenUnitCost, money, num, pct, preciseNum, unitMoney } from "@/lib/recipes/costing";
import { allergenLabels, parseAllergens } from "@/lib/recipes/allergens";
import { recipeFormValue } from "@/lib/recipes/recipe-form";
import { displayMeasure } from "@/lib/recipes/units";
import { useLeaveGuard } from "./useLeaveGuard";

const tabs = [
  ["formula", "Formula & method"],
  ["dependencies", "Cost rollup & dependencies"],
  ["compliance", "HACCP & compliance"],
  ["history", "History / changelog"],
] as const;
type RecipeTab = typeof tabs[number][0];
type WorkspaceState = {
  activeTab: RecipeTab;
  setActiveTab: (tab: RecipeTab) => void;
  scale: number | null;
  allergens: string[];
  /** The formula row the panel is about. */
  picked: string | null;
  pick: (id: string) => void;
  /** Compare the form with the saved recipe again. */
  checkForm: () => void;
};
const WorkspaceContext = createContext<WorkspaceState | null>(null);
export const useRecipeWorkspace = () => useContext(WorkspaceContext);
function useWorkspace() {
  const workspace = useRecipeWorkspace();
  if (!workspace) throw new Error("Recipe workspace is required");
  return workspace;
}

type Props = {
  recipe: { id: string; name: string; prodCode: string; version: number; category: string; station: string | null; yieldQty: number; yieldUnit: string; menuPrice: number | null };
  canEdit: boolean;
  /** Edit mode (?edit=1). Otherwise the page is read-only and holds no form. */
  editing: boolean;
  /** The saved recipe as an untouched form would send it. */
  saved: string;
  labelWarning: string | null;
  /** Allergens an ingredient's name suggests that nobody has tagged. */
  likelyMissing: LikelyMissing[];
  /** "No brisket found. Check the recipe.", when it applies. */
  proteinWarning: ReactNode;
  /** "Per plate, 0.75 oz": what one plate of the first dish that uses this costs. */
  perPlate: { label: string; cost: number; note: string } | null;
  panel: ReactNode;
  keeping: string;
  totalCost: number;
  ingredientsCost: number;
  subRecipesCost: number;
  complete: boolean;
  allergens: string[];
  inheritedAllergens: string[];
  staleItems: { id: string; name: string }[];
  saveAction: (data: FormData) => Promise<void>;
  children: ReactNode;
};

// A formula row being added or edited saves on its own, so it isn't part of Save Changes, but leaving would lose it.
function unfinishedRow(root: HTMLElement | null) {
  return [...(root?.querySelectorAll<HTMLFormElement>("#recipe-ingredients form") ?? [])].some(form => form.dataset.unsaved === "true"
    || (form.dataset.unsaved !== undefined && [...form.elements].some(field => (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
      && !field.disabled && field.type !== "hidden" && field.getAttribute("role") !== "combobox" && field.value !== field.defaultValue)));
}

export function RecipeWorkspace({ recipe, canEdit, editing, saved, labelWarning, likelyMissing, proteinWarning, perPlate, panel, keeping, totalCost, ingredientsCost, subRecipesCost, complete, allergens: initialAllergens, inheritedAllergens, staleItems, saveAction, children }: Props) {
  const [activeTab, setActiveTab] = useState<RecipeTab>("formula");
  const [multiplier, setMultiplier] = useState("1");
  const [picked, pick] = useState<string | null>(null);
  // Typed values that the summary shows live. Null follows the saved recipe.
  const [typed, setTyped] = useState<{ menuPrice?: string; yieldQty?: string; yieldUnit?: string; allergens?: string[] }>({});
  const allergens = parseAllergens([...(typed.allergens ?? initialAllergens), ...inheritedAllergens].join(","));
  const [current, setCurrent] = useState<string | null>(null);
  // What the last save sent, until the page itself catches up with it.
  const [sent, setSent] = useState<{ value: string; before: string } | null>(null);
  const [outcome, setOutcome] = useState<"" | "saved" | "partly" | "failed">("");
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState(editing);
  if (mode !== editing) { setMode(editing); setTyped({}); setCurrent(null); setSent(null); setOutcome(""); }
  const dirty = editing && current !== null && current !== (sent?.before === saved ? sent.value : saved);
  const running = useRef<Promise<void> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const checkForm = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    // A number box holding "1e" reports itself as blank, so it counts as a change on its own.
    const halfTyped = [...form.elements].some(field => field instanceof HTMLInputElement && field.validity.badInput);
    setCurrent(recipeFormValue(new FormData(form)) + (halfTyped ? " unfinished" : ""));
  }, []);
  const changed = (target: EventTarget) => {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
    if (target.form !== formRef.current && !target.closest("#recipe-method")) return;
    setOutcome(""); checkForm();
  };
  const root = useRef<HTMLDivElement>(null);
  const scale = multiplier.trim() && Number.isFinite(Number(multiplier)) && Number(multiplier) > 0 && Number(multiplier) * recipe.yieldQty <= 100000000 ? Number(multiplier) : null;
  const menuPrice = typed.menuPrice ?? String(recipe.menuPrice ?? "");
  const yieldQty = typed.yieldQty ?? String(recipe.yieldQty), yieldUnit = typed.yieldUnit ?? recipe.yieldUnit;
  const perUnit = complete && Number(yieldQty) > 0 ? costPerYieldUnit(totalCost, Number(yieldQty)) : null;
  const price = menuPrice.trim() !== "" && Number.isFinite(Number(menuPrice)) ? Number(menuPrice) : null;
  const foodCost = perUnit == null ? null : foodCostPct(perUnit, price);
  const typedUnit = yieldUnit.trim() || recipe.yieldUnit, costUnit = costUnitLabel(typedUnit);
  const small = kitchenUnitCost(perUnit ?? 0, typedUnit), smallCost = perUnit == null ? null : small.cost;

  useLeaveGuard({
    unsaved: () => editing && (dirty || saving || unfinishedRow(root.current)),
    settle: () => running.current ?? Promise.resolve(),
    message: "This recipe has unsaved changes. Leave without saving them?",
    stays: place => place.pathname === `/recipes/${recipe.id}` && new URLSearchParams(place.search).get("edit") === "1",
    // Forms on the recipe itself stay on the page; signing out doesn't.
    holdsForm: form => !root.current?.contains(form) && !form.closest("dialog"),
    back: true,
  });

  async function save(form: HTMLFormElement) {
    const data = new FormData(form), value = recipeFormValue(data);
    setSaving(true); setOutcome("");
    try {
      // The complete form goes to updateRecipe. Preventing the native action
      // reset preserves edits made while the request runs.
      await saveAction(data);
      setSent({ value, before: saved });
      setOutcome(recipeFormValue(new FormData(form)) === value ? "saved" : "partly");
    } catch { setOutcome("failed"); } finally { setSaving(false); }
  }
  const status = saving ? "Saving…"
    : outcome === "failed" ? "Could not save. Your edits are kept; check the fields and retry."
    : dirty ? (outcome === "partly" ? "Earlier changes saved. New edits unsaved" : "Unsaved changes")
    : outcome ? "Changes saved" : "";

  function reviewStale() {
    // The dependency tree includes nested prices as well as direct ingredients.
    flushSync(() => setActiveTab("dependencies"));
    const explorer = root.current?.querySelector<HTMLElement>(".recipe-dependency-explorer");
    explorer?.querySelectorAll("details").forEach(details => { details.open = true; });
    const row = Array.from(explorer?.querySelectorAll<HTMLElement>("[data-dependency-id]") ?? []).find(node => staleItems.some(item => item.id === node.dataset.dependencyId));
    const target = row ?? explorer;
    if (target) {
      target.scrollIntoView({ block: "center", behavior: "smooth" });
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.animate([{ backgroundColor: "var(--color-warn-bg)" }, { backgroundColor: "transparent" }], { duration: 2200 });
    }
  }

  return <WorkspaceContext.Provider value={{ activeTab, setActiveTab, scale, allergens, picked, pick, checkForm }}>
    <div ref={root} data-tab={activeTab} className={`recipe-editor-workspace ${editing ? "recipe-editing" : ""}`} onInput={event => changed(event.target)} onChange={event => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.name === "allergen") {
        const picked = Array.from(root.current?.querySelectorAll<HTMLInputElement>('input[name="allergen"]:checked:not(:disabled)') ?? []).map(input => input.value);
        setTyped(values => ({ ...values, allergens: picked }));
      }
      changed(target);
    }}>
      {/* autoComplete off: a reload shows the saved recipe instead of the browser's leftover typing. */}
      {editing && <form id="recipeForm" ref={formRef} noValidate autoComplete="off" onSubmit={event => {
        event.preventDefault();
        if (running.current) return;
        const form = event.currentTarget;
        // Reveal the first invalid field before native validation focuses it.
        // Every associated field stays mounted, including the hidden panels.
        const invalid = Array.from(form.elements).find((element): element is HTMLInputElement => "validity" in element && !(element as HTMLInputElement).validity.valid);
        if (invalid) {
          const panel = invalid.closest<HTMLElement>("[data-recipe-tab]");
          if (panel) flushSync(() => setActiveTab(panel.dataset.recipeTab as RecipeTab));
          invalid.reportValidity();
          return;
        }
        running.current = save(form).finally(() => { running.current = null; });
      }}><input type="hidden" name="id" value={recipe.id} /></form>}

      <div className="two-pane">
      <div className="two-pane-main">
      <header className="recipe-command-header">
        <Link href="/recipes" className="inline-flex min-h-9 items-center text-muted hover:text-ink">All recipes</Link>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="text-[32px] font-semibold leading-[1.12] tracking-[-0.03em] text-ink [overflow-wrap:anywhere]">{recipe.name}</h1>
            <p className="mt-1 text-muted">{recipe.category}{recipe.station && ` for ${recipe.station}`}<span className="ml-4">{recipe.prodCode}, version {recipe.version}</span></p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="recipe-print-group" role="group" aria-label="Print options">
              <Link href={`/recipes/${recipe.id}/print`} aria-label="Print Recipe Card">Print</Link>
              <Link href={`/recipes/${recipe.id}/print?costs=1`} aria-label="Print with Costing">Print with costing</Link>
            </div>
            {canEdit && <LinkButton href={`/recipes/import?update=${recipe.id}`} variant="secondary">Paste an update</LinkButton>}
            {canEdit && !editing && <LinkButton href={`/recipes/${recipe.id}?edit=1`}>Edit recipe</LinkButton>}
            {editing && <><LinkButton href={`/recipes/${recipe.id}`} variant="secondary">Done editing</LinkButton>
              <Button type="submit" form="recipeForm" disabled={saving || !dirty}>{saving ? "Saving…" : "Save changes"}</Button></>}
          </div>
        </div>
        {editing && status && <p role={outcome === "failed" ? "alert" : "status"} className={`mt-2 text-sm ${outcome === "failed" ? "text-danger" : dirty ? "font-medium text-warn" : "text-muted"}`}>{status}</p>}
      </header>

      <section aria-label="Allergen summary" className={`mt-5 rounded-lg px-4 py-3 ${likelyMissing.length ? "bg-danger-bg" : labelWarning ? "bg-warn-bg" : "bg-panel"}`}>
        <p><strong className="font-semibold">{allergens.length ? `Contains ${allergenLabels(allergens).toLowerCase()}.` : labelWarning ? "Allergens not verified." : "No allergens tagged."}</strong>
          {labelWarning && <span className={likelyMissing.length ? "" : "text-warn"}> {allergens.length > 0 && "Not verified: "}{labelWarning.replace(" — verify before serving", "")}.</span>}</p>
        {likelyMissing.length > 0 && <div className="mt-2"><AllergenSuggestions rows={likelyMissing} canEdit={canEdit} /></div>}
        <p className="mt-1 text-sm text-muted">{keeping}. <RecipeTabButton tab="compliance">Food safety and storage</RecipeTabButton></p>
      </section>
      {proteinWarning}

      <div role="tablist" aria-label="Recipe sections" className="recipe-tabs">{tabs.map(([id, label], index) => <button type="button" role="tab" id={`recipe-tab-${id}`} key={id} aria-controls={`recipe-panel-${id}`} aria-selected={activeTab === id} tabIndex={activeTab === id ? 0 : -1} onClick={() => setActiveTab(id)} onKeyDown={event => {
        const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
        if (next !== null) { event.preventDefault(); setActiveTab(tabs[next][0]); document.getElementById(`recipe-tab-${tabs[next][0]}`)?.focus(); }
      }}>{label}</button>)}</div>
      <div hidden={activeTab !== "formula" && activeTab !== "dependencies"} className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">{scale === null ? "Enter a batch size" : `Ingredients for ${num(recipe.yieldQty * scale)}${/^\d/.test(recipe.yieldUnit) ? " ×" : ""} ${recipe.yieldUnit}`}{scale !== null && scale !== 1 && <span className="ml-3 text-sm font-normal tracking-normal text-muted">Standard batch is {num(recipe.yieldQty)} {recipe.yieldUnit}</span>}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" className="recipe-scale-pills" aria-label="Batch size">{[0.5, 1, 2, 4].map(value => <button key={value} type="button" aria-label={`${value} times standard batch`} aria-pressed={scale === value} onClick={() => setMultiplier(String(value))}>{value === 0.5 ? "½" : value}×</button>)}</div>
          <label className="flex items-center gap-2 text-sm text-muted">Other
            <Input aria-label="Custom batch multiplier" className="recipe-custom-scale" type="number" min="0.000001" step="any" max={100000000 / recipe.yieldQty} value={multiplier} onChange={event => setMultiplier(event.target.value)} aria-invalid={scale === null} /></label>
        </div>
      </div>
      {staleItems.length > 0 && <button type="button" onClick={reviewStale} className="mt-2 text-sm text-warn underline underline-offset-4" title={staleItems.map(item => item.name).join(", ")}>{staleItems.length === 1 ? "1 price is" : `${staleItems.length} prices are`} over 90 days old. Show {staleItems.length === 1 ? "it" : "them"}</button>}
      <div className="mt-4">{children}</div>
      </div>
      <aside aria-label="Cost and details" data-recipe-tab="formula" hidden={activeTab !== "formula"} className="two-pane-panel">
        <section aria-label="Recipe cost overview" className="recipe-kpis">
          <Kpi label={`Cost per ${small.unit}`}><p className="recipe-kpi-value" title={money(smallCost, 5)}>{unitMoney(smallCost)}</p>{!complete && <p className="recipe-kpi-note text-warn"><RecipeTabButton tab="dependencies">Incomplete. See what’s missing</RecipeTabButton></p>}</Kpi>
          {perPlate && complete && !editing && <Kpi label={perPlate.label}><p className="recipe-kpi-value" title={money(perPlate.cost, 5)}>{unitMoney(perPlate.cost)}</p><p className="recipe-kpi-note">{perPlate.note}</p></Kpi>}
          <Kpi label="Batch cost"><p className="recipe-kpi-value"><ScaledCost plain value={complete ? totalCost : null} /></p>{complete && subRecipesCost > 0 && <p className="recipe-kpi-note"><ScaledCost plain value={ingredientsCost} /> ingredients, <ScaledCost plain value={subRecipesCost} /> sub-recipes</p>}</Kpi>
          {(editing || price !== null) && <Kpi label="Menu price">
            {editing ? <label className="flex items-center gap-1"><span className="text-xl text-muted">$</span><Input aria-label="Menu Price ($)" form="recipeForm" name="menuPrice" type="number" step="0.00001" min="0" value={menuPrice} onChange={event => setTyped(values => ({ ...values, menuPrice: event.target.value }))} placeholder="Not set" className="recipe-price-input" /></label> : <p className="recipe-kpi-value" title={money(price, 5)}>{unitMoney(price)}</p>}
            {foodCost != null && <p className="recipe-kpi-note">{pct(foodCost)} food cost{perUnit != null && price != null && <>, <span title={money(price - perUnit, 5)}>{unitMoney(price - perUnit)}</span> margin per {costUnit}</>}</p>}
          </Kpi>}
          {editing && <Kpi label="Standard batch makes">
            <div className="flex gap-2">
              <Input aria-label="Yield qty" form="recipeForm" name="yieldQty" type="number" step="any" min="0.0001" required value={yieldQty} onChange={event => setTyped(values => ({ ...values, yieldQty: event.target.value }))} className="recipe-price-input" />
              <Input aria-label="Yield unit" form="recipeForm" name="yieldUnit" required value={yieldUnit} onChange={event => setTyped(values => ({ ...values, yieldUnit: event.target.value }))} className="recipe-price-input" />
            </div>
            <p className="recipe-kpi-note">Cost and food cost follow it.</p>
          </Kpi>}
        </section>
        {panel}
      </aside>
      </div>
    </div>
  </WorkspaceContext.Provider>;
}

function Kpi({ label, children }: { label: string; children: ReactNode }) {
  return <div className="recipe-kpi"><h2 className="text-muted">{label}</h2>{children}</div>;
}
export function RecipeTabPanel({ tab, children }: { tab: RecipeTab; children: ReactNode }) {
  const { activeTab } = useWorkspace();
  return <section role="tabpanel" id={`recipe-panel-${tab}`} aria-labelledby={`recipe-tab-${tab}`} data-recipe-tab={tab} hidden={activeTab !== tab} className={activeTab !== tab ? "hidden" : ""} tabIndex={0}>{children}</section>;
}
export function RecipeTabButton({ tab, children }: { tab: RecipeTab; children: ReactNode }) {
  const { setActiveTab } = useWorkspace();
  return <button type="button" onClick={() => { setActiveTab(tab); document.getElementById(`recipe-tab-${tab}`)?.focus(); }} className="text-data underline underline-offset-4">{children}</button>;
}
export function ScaledQuantity({ quantity, unit, purchased = false }: { quantity: number | null; unit: string; purchased?: boolean }) {
  const { scale } = useWorkspace();
  if (scale === null || quantity === null) return <>—</>;
  const measured = purchased ? { qty: quantity * scale, label: unit } : displayMeasure(quantity * scale, unit);
  return <>{purchased ? preciseNum(measured.qty) : num(measured.qty)} {measured.label}</>;
}
/** `plain` keeps the surrounding typeface: in this app `tabular-nums` also switches to the monospace font. */
export function ScaledCost({ value, share, plain = false }: { value: number | null; share?: number | null; plain?: boolean }) {
  const { scale } = useWorkspace();
  const scaled = value === null || scale === null ? null : value * scale;
  const cost = <span className={plain ? undefined : "tabular-nums"} title={plain ? money(scaled, 5) : undefined}>{money(scaled)}</span>;
  if (share == null || scale === null) return cost;
  // The tooltip covers the number too: a 4px bar alone is hard to hit.
  return <span title={`${num(share)}% of batch cost`}>{cost}<span className="recipe-cost-share"><span style={{ width: `${Math.max(0, Math.min(100, share))}%` }} /></span></span>;
}
export function FormulaQuickAdd({ raw, subRecipe }: { raw: ReactNode; subRecipe: ReactNode }) {
  const [kind, setKind] = useState("raw");
  return <div className="recipe-quick-add"><div className="mb-3 flex gap-2" aria-label="Formula item type"><button type="button" aria-pressed={kind === "raw"} onClick={() => setKind("raw")}>Ingredient</button><button type="button" aria-pressed={kind === "sub"} onClick={() => setKind("sub")}>Sub-recipe</button></div><div hidden={kind !== "raw"}>{raw}</div><div hidden={kind !== "sub"}>{subRecipe}</div></div>;
}
export function DeleteRecipeForm({ id, action }: { id: string; action: (data: FormData) => Promise<void> }) {
  const [confirmed, setConfirmed] = useState(false);
  return <details className="recipe-delete"><summary className="cursor-pointer text-sm text-muted">Delete recipe</summary><form action={action} className="mt-3 space-y-3"><input type="hidden" name="id" value={id} /><label className="flex items-start gap-2 text-sm text-muted"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I confirm I want to permanently delete this recipe.</label><Button type="submit" variant="danger" disabled={!confirmed}>Delete recipe</Button></form></details>;
}
