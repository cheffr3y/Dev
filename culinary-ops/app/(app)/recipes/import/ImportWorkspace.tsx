"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ComboPicker, type ComboOption } from "@/components/ComboPicker";
import { Badge, Button, Card, CardHeader, cn, Field, Input, Select, Textarea } from "@/components/ui";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";
import { INGREDIENT_CATEGORIES } from "@/lib/ingredients/ingredient-fields";
import { allergenLabel, parseAllergens } from "@/lib/recipes/allergens";
import { componentBatchFactor, costPerYieldUnit, costUnitLabel, isUnpriced, lineCost, money, num } from "@/lib/recipes/costing";
import { allergenGaps, yieldCheck } from "@/lib/recipes/import-checks";
import { buildMatcher, type Match } from "@/lib/recipes/import-match";
import { parseRecipes, type ParsedLine, type ParsedRecipe } from "@/lib/recipes/import-parse";
import { fittingMeasure, planImport, resolveTarget, type ImportItem, type ImportRecipe, type ImportTarget, type RecipeImport } from "@/lib/recipes/import-plan";
import { unitFamily, unitLabel, UNIT_OPTIONS } from "@/lib/recipes/units";
import { ChatGptSetup } from "./ChatGptSetup";
import { importRecipe } from "./actions";

type Item = ImportItem & { category: string; allergens: string | null; unitCost: number };
type Recipe = ImportRecipe & { category: string; allergens: string; cost: number; complete: boolean };
type Row = {
  id: number; line: ParsedLine; ref: string; how: Match["how"] | "picked" | "new" | "";
  quantity: string; unit: string; note: string; skip: boolean; newName: string; newCategory: string; newUnit: string;
};
type Draft = Pick<ParsedRecipe, "name" | "category" | "station" | "yieldUnit" | "shelfLife" | "storage" | "criticalNotes" | "allergens"> & { yieldQty: string; prep: string; cook: string; method: string; rows: Row[] };

const ALL_UNITS = UNIT_OPTIONS.flatMap(group => group.units);
const BOUGHT_BY = { weight: "lb", volume: "gallon", count: "each" } as const;
const capital = (text: string) => text.replace(/^\p{Ll}/u, letter => letter.toUpperCase());
const minutes = (text: string) => text.trim() ? Math.round(Number(text)) : null;

function targetOf(row: Row): ImportTarget | null {
  if (row.how === "new") return { kind: "new", name: row.newName, category: row.newCategory, unit: row.newUnit };
  const cut = row.ref.indexOf(":"), kind = row.ref.slice(0, Math.max(cut, 0)), id = row.ref.slice(cut + 1);
  return id && (kind === "item" || kind === "recipe") ? { kind, id } : null;
}

export function ImportWorkspace({ items, recipes, remembered }: { items: Item[]; recipes: Recipe[]; remembered: [string, string][] }) {
  const router = useRouter(), [saving, startSaving] = useTransition(), rowsRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(""), [found, setFound] = useState<ParsedRecipe[]>([]), [chosen, setChosen] = useState(0), [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState("");
  const catalog = useMemo(() => ({ items, recipes }), [items, recipes]);
  const matcher = useMemo(() => buildMatcher([...items.map(item => ({ ref: `item:${item.id}`, name: item.name })), ...recipes.map(recipe => ({ ref: `recipe:${recipe.id}`, name: recipe.name }))], new Map(remembered)), [items, recipes, remembered]);
  const options = useMemo<ComboOption[]>(() => [
    ...items.map(item => ({ id: `item:${item.id}`, label: item.name, meta: isUnpriced(item.unitCost) ? `no price / ${unitLabel(item.unit)}` : `${money(item.unitCost, 5)} / ${unitLabel(item.unit)}`, keywords: item.category })),
    ...recipes.map(recipe => ({ id: `recipe:${recipe.id}`, label: recipe.name, meta: `Sub-recipe · makes ${num(recipe.yieldQty)} ${unitLabel(recipe.yieldUnit)}`, keywords: `sub-recipe house ${recipe.category}` })),
  ], [items, recipes]);

  function open(recipe: ParsedRecipe, index: number) {
    setChosen(index); setMessage("");
    setDraft({
      name: recipe.name, category: recipe.category, station: recipe.station, yieldQty: recipe.yieldQty == null ? "" : String(recipe.yieldQty), yieldUnit: recipe.yieldUnit,
      prep: recipe.prepMinutes?.toString() ?? "", cook: recipe.cookMinutes?.toString() ?? "", shelfLife: recipe.shelfLife, storage: recipe.storage, criticalNotes: recipe.criticalNotes,
      allergens: recipe.allergens, method: recipe.steps.join("\n"),
      rows: recipe.ingredients.map((line, id) => {
        const match = matcher.best(line.name), first = line.measures[0], family = unitFamily(first?.unit ?? "");
        const row: Row = { id, line, ref: match?.ref ?? "", how: match?.how ?? "", quantity: first ? String(first.quantity) : "", unit: first?.unit ?? "each", note: line.note, skip: false,
          newName: capital(line.name), newCategory: "Other", newUnit: family ? BOUGHT_BY[family] : "each" };
        return refit(row);
      }),
    });
  }
  // The paste may give an amount two ways ("2 cups (240 g)"): use the one this ingredient is costed in.
  function refit(row: Row): Row {
    const target = targetOf(row), untouched = row.line.measures.some(measure => String(measure.quantity) === row.quantity && measure.unit === row.unit);
    const fit = target && untouched ? fittingMeasure(row.line.measures, target, catalog) : null;
    return fit ? { ...row, quantity: String(fit.quantity), unit: fit.unit } : row;
  }
  function read(source: string) {
    const parsed = parseRecipes(source);
    setText(source); setFound(parsed);
    if (parsed.length) open(parsed[parsed.length - 1], parsed.length - 1); // the newest version is last in a chat
    else { setDraft(null); setMessage("I couldn't find an ingredient list in that. Copy the whole recipe, including the Ingredients heading, and paste it again."); }
  }
  const set = (change: Partial<Draft>) => { setMessage(""); setDraft(current => current && { ...current, ...change }); };
  const setRow = (id: number, change: Partial<Row>, fit = false) => { setMessage(""); setDraft(current => current && { ...current, rows: current.rows.map(row => row.id !== id ? row : fit ? refit({ ...row, ...change }) : { ...row, ...change }) }); };

  const review = useMemo(() => {
    const active = (draft?.rows ?? []).filter(row => !row.skip), ready = active.flatMap(row => { const target = targetOf(row); return target ? [{ row, target }] : []; });
    const lines: RecipeImport["lines"] = ready.map(({ row, target }) => ({ source: row.line.name.slice(0, 300), target, quantity: Number(row.quantity) || 0, unit: row.unit, note: row.note.trim(), group: row.line.group }));
    const plan = planImport({ name: draft?.name ?? "", lines }, catalog), issues = new Map<number, string>(), costs = new Map<number, number | null>(), combined = new Map<number, string>(), carriers = new Map<string, string[]>();
    let estimate = false;
    for (const row of active) {
      if (!targetOf(row)) issues.set(row.id, "Not matched yet. Pick the ingredient, add it as new, or leave it out.");
      else if (row.how === "guess") issues.set(row.id, "Best guess. Is this the right one?");
      else if (row.how === "new" && !row.newName.trim()) issues.set(row.id, "Name the new ingredient.");
      else if (!row.quantity.trim() || !(Number(row.quantity) >= 0)) issues.set(row.id, `Enter an amount${row.line.note ? ` (the recipe says "${row.line.note}")` : ""}.`);
    }
    for (const problem of plan.problems) if (problem.line != null) { const { id } = ready[problem.line].row; if (!issues.has(id)) issues.set(id, problem.message); }
    ready.forEach(({ row, target }) => {
      const quantity = Number(row.quantity) || 0, resolved = resolveTarget(target, catalog);
      const item = target.kind === "item" ? items.find(entry => entry.id === target.id) : undefined, recipe = target.kind === "recipe" ? recipes.find(entry => entry.id === target.id) : undefined;
      const fits = !!resolved?.fits(row.unit), priced = item ? !isUnpriced(item.unitCost) : !!recipe && recipe.complete;
      costs.set(row.id, !fits || (!item && !recipe) || (item && !priced) ? null : item ? lineCost({ quantity, unit: row.unit, item }).cost : recipe!.cost * componentBatchFactor(quantity, row.unit, recipe!.yieldQty, recipe!.yieldUnit).batches);
      if (!fits || !priced) estimate = true;
      for (const key of parseAllergens(item?.allergens ?? recipe?.allergens)) carriers.set(key, [...(carriers.get(key) ?? []), (item ?? recipe)!.name]);
    });
    for (const line of plan.lines) if (line.from.length > 1) line.from.forEach((index, position) => combined.set(ready[index].row.id, position
      ? `Added to the ${line.name} line above.` : `Listed ${line.from.length} times, so it saves as one line: ${num(line.quantity)} ${unitLabel(line.unit)}, "${line.note}".`));
    const total = [...costs.values()].reduce<number>((sum, cost) => sum + (cost ?? 0), 0), yieldQty = Number(draft?.yieldQty) || 0;
    const looks = [...allergenGaps(draft?.allergens ?? [], carriers), yieldCheck(plan.lines, items, yieldQty, draft?.yieldUnit ?? "")].filter((note): note is string => !!note);
    const general = plan.problems.filter(problem => problem.line == null).map(problem => problem.message);
    if (draft && !draft.name.trim()) general.push("Give the recipe a name.");
    if (draft && !(yieldQty > 0)) general.push("Enter how much this makes.");
    if (draft && !lines.length) general.push("Keep at least one ingredient.");
    return { active, lines, issues, costs, combined, looks, general, total, estimate: estimate || ready.length < active.length, yieldQty };
  }, [draft, catalog, items, recipes]);

  // Fixing a unit can mean setting an ingredient's weight in another tab; pick that up on return.
  const waiting = review.issues.size > 0;
  useEffect(() => {
    if (!waiting) return;
    const refresh = () => router.refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [waiting, router]);

  function save() {
    if (!draft) return;
    if (review.general.length || review.issues.size) {
      setMessage([...review.general, ...(review.issues.size ? [`${review.issues.size} ${review.issues.size === 1 ? "ingredient still needs" : "ingredients still need"} you.`] : [])].join(" "));
      rowsRef.current?.querySelector("[data-needs-you]")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const payload: RecipeImport = { name: draft.name, category: draft.category, station: draft.station, yieldQty: review.yieldQty, yieldUnit: draft.yieldUnit, prepMinutes: minutes(draft.prep), cookMinutes: minutes(draft.cook),
      shelfLife: draft.shelfLife, storage: draft.storage, criticalNotes: draft.criticalNotes, allergens: draft.allergens,
      steps: draft.method.split("\n").map(step => step.trim()).filter(Boolean), skipped: draft.rows.filter(row => row.skip).map(row => row.line.raw.slice(0, 500)), lines: review.lines };
    startSaving(async () => {
      try {
        const result = await importRecipe(payload);
        if (result.ok) router.push(`/recipes/${result.recipeId}?edit=1`); else setMessage(result.error);
      } catch { setMessage("Connection interrupted. Your review is still here. Check Recipes to see if it saved before trying again."); }
    });
  }

  if (!draft) return <div className="space-y-4">
    <Card className="p-4">
      <Field label="Recipe text"><Textarea autoFocus rows={14} value={text} placeholder="Click here and paste (⌘V)." aria-label="Recipe text" onChange={event => { setText(event.target.value); setMessage(""); }}
        onPaste={event => { const pasted = event.clipboardData.getData("text/plain"); if (!text.trim() && pasted.trim()) { event.preventDefault(); read(pasted); } }} /></Field>
      <div className="mt-3 flex flex-wrap items-center gap-3"><Button type="button" disabled={!text.trim()} onClick={() => read(text)}>Read recipe</Button><span className="text-xs text-zinc-500">Nothing is saved until you&apos;ve checked it.</span></div>
      {message && <p role="alert" className="mt-3 text-sm text-safety-600">{message}</p>}
    </Card>
    <ChatGptSetup items={items} recipes={recipes} />
  </div>;

  const parsed = found[chosen], guesses = review.active.filter(row => row.how === "guess"), listed = parsed.allergens;
  return <div className="space-y-4">
    {found.length > 1 && <Card className="p-4"><fieldset><legend className="text-sm font-medium text-ink">This paste has {found.length} recipes. Which one?</legend>
      <div className="mt-2 flex flex-wrap gap-2">{found.map((recipe, index) => <label key={index} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm", index === chosen ? "border-primary bg-stone" : "border-hairline")}>
        <input type="radio" name="which-recipe" checked={index === chosen} onChange={() => open(recipe, index)} /><span>{recipe.name || `Recipe ${index + 1}`} <span className="text-xs text-zinc-500">{recipe.ingredients.length} ingredients · {recipe.steps.length} steps{index === found.length - 1 ? " · latest" : ""}</span></span></label>)}</div>
    </fieldset></Card>}

    <Card className="p-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2"><Field label="Name"><Input value={draft.name} onChange={event => set({ name: event.target.value })} /></Field></div>
        <Field label="Category"><Select value={draft.category} onChange={event => set({ category: event.target.value })}>{RECIPE_CATEGORIES.map(category => <option key={category}>{category}</option>)}</Select></Field>
        <Field label="Station"><Input value={draft.station} onChange={event => set({ station: event.target.value })} /></Field>
        <Field label="Yield qty"><Input type="number" min="0" step="any" value={draft.yieldQty} onChange={event => set({ yieldQty: event.target.value })} /></Field>
        <Field label="Yield unit" hint={parsed.yieldText ? `Recipe says: ${parsed.yieldText}` : undefined}><Input value={draft.yieldUnit} onChange={event => set({ yieldUnit: event.target.value })} /></Field>
        <Field label="Prep (min)"><Input type="number" min="0" value={draft.prep} onChange={event => set({ prep: event.target.value })} /></Field>
        <Field label="Cook (min)"><Input type="number" min="0" value={draft.cook} onChange={event => set({ cook: event.target.value })} /></Field>
      </div>
    </Card>

    <Card>
      <CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><h2>Ingredients</h2>
        <span className="font-normal text-zinc-500">{review.active.length - review.issues.size} of {review.active.length} ready</span></div></CardHeader>
      {guesses.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-hairline bg-watch-50 px-4 py-2 text-sm text-watch-800"><span>{guesses.length} best {guesses.length === 1 ? "guess" : "guesses"} to check. Whatever you confirm is remembered for next time.</span>
        {guesses.length > 1 && <Button type="button" variant="secondary" onClick={() => set({ rows: draft.rows.map(row => row.how === "guess" ? { ...row, how: "picked" } : row) })}>All {guesses.length} are right</Button>}</div>}
      <div ref={rowsRef}>{draft.rows.map(row => <ImportRow key={row.id} row={row} catalog={catalog} options={options} ranked={matcher.ranked} issue={review.issues.get(row.id)} combined={review.combined.get(row.id)} cost={review.costs.get(row.id)} change={(change, fit) => setRow(row.id, change, fit)} />)}</div>
      <p className="border-t border-hairline px-4 py-2.5 text-right text-sm text-ink"><span className="text-zinc-500">{review.estimate ? "Cost so far (some lines aren't costed)" : "Batch cost"}</span> <strong className="tabular-nums">{money(review.total)}</strong>{review.yieldQty > 0 && draft.yieldUnit.trim() && <span className="tabular-nums text-zinc-500"> · {money(costPerYieldUnit(review.total, review.yieldQty))} per {costUnitLabel(draft.yieldUnit)}</span>}</p>
    </Card>

    {review.looks.length > 0 && <Card className="border-watch-300 bg-watch-50 p-4"><h2 className="text-sm font-semibold text-watch-800">Worth a look</h2><ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-watch-800">{review.looks.map(note => <li key={note}>{note}</li>)}</ul></Card>}

    <Card className="space-y-3 p-4">
      <Field label="Method" hint="One step per line. The words before “ — ” become the step's heading."><Textarea rows={Math.min(24, draft.method.split("\n").length * 2 + 1)} value={draft.method} onChange={event => set({ method: event.target.value })} /></Field>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Critical / food safety"><Textarea rows={3} value={draft.criticalNotes} onChange={event => set({ criticalNotes: event.target.value })} /></Field>
        <Field label="Storage & holding"><Textarea rows={3} value={draft.storage} onChange={event => set({ storage: event.target.value })} /></Field>
        <Field label="Shelf life"><Input value={draft.shelfLife} onChange={event => set({ shelfLife: event.target.value })} /></Field>
        <fieldset><legend className="mb-1 text-xs font-semibold uppercase tracking-[0.02em] text-zinc-600">Allergens the recipe lists</legend>
          {listed.length ? <div className="flex flex-wrap gap-x-4 gap-y-1">{listed.map(key => <label key={key} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={draft.allergens.includes(key)} onChange={event => set({ allergens: event.target.checked ? [...draft.allergens, key] : draft.allergens.filter(entry => entry !== key) })} />{allergenLabel(key)}</label>)}</div> : <p className="text-sm text-zinc-500">None listed.</p>}
          <p className="mt-1 whitespace-pre-line text-xs text-zinc-500">{parsed.allergenText && <>It says: “{parsed.allergenText}” </>}Your ingredients add their own tags on top.</p></fieldset>
      </div>
      {parsed.leftovers.length > 0 && <details className="text-sm text-zinc-600"><summary className="cursor-pointer font-medium">Not saved: {parsed.leftovers.length} other {parsed.leftovers.length === 1 ? "line" : "lines"} from the paste</summary><p className="mt-1 text-xs text-zinc-500">The app has no field for these. Copy anything you want into the boxes above.</p><ul className="mt-2 space-y-1">{parsed.leftovers.map((line, index) => <li key={index} className="border-l-2 border-hairline pl-2">{line}</li>)}</ul></details>}
    </Card>

    <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-hairline bg-cream py-3">
      <Button type="button" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save recipe"}</Button>
      <Button type="button" variant="secondary" disabled={saving} onClick={() => { setDraft(null); setFound([]); setText(""); setMessage(""); }}>Start over</Button>
      <p role={message ? "alert" : "status"} className={cn("text-sm", message ? "text-safety-600" : "text-zinc-500")}>{message || (review.issues.size || review.general.length ? [...review.general, ...(review.issues.size ? [`${review.issues.size} to check`] : [])].join(" ") : "Everything is matched. Ready to save.")}</p>
    </div>
  </div>;
}

function ImportRow({ row, catalog, options, ranked, issue, combined, cost, change }: {
  row: Row; catalog: { items: Item[]; recipes: Recipe[] }; options: ComboOption[]; ranked: (name: string) => string[]; issue?: string; combined?: string; cost?: number | null; change: (change: Partial<Row>, fit?: boolean) => void;
}) {
  const name = row.line.name, target = targetOf(row), resolved = target && resolveTarget(target, catalog);
  // Likely matches first, so an empty search box already shows good choices.
  const sorted = useMemo(() => { const likely = ranked(name), first = new Set(likely); return [...likely.flatMap(ref => options.find(option => option.id === ref) ?? []), ...options.filter(option => !first.has(option.id))]; }, [name, options, ranked]);
  const units = [...new Set([...(resolved?.units ?? ALL_UNITS), row.unit])];
  if (row.skip) return <div className="flex flex-wrap items-center gap-3 border-b border-hairline px-4 py-2 text-sm text-zinc-500"><s>{row.line.raw}</s><span>Left out. Its cost and allergens won&apos;t count.</span><button type="button" className="text-action underline" onClick={() => change({ skip: false })}>Put it back</button></div>;
  return <div role="group" aria-label={name} data-needs-you={issue ? true : undefined} className={cn("border-b border-l-4 border-b-hairline px-3 py-2.5", issue ? "border-l-watch-400" : "border-l-transparent")}>
    <div className="grid grid-cols-2 items-start gap-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_5.5rem_6rem_minmax(0,1fr)_4.5rem_4rem]">
      <div className="col-span-2 self-center text-sm text-ink lg:col-span-1"><span className="text-xs text-zinc-500">{row.line.group && `${row.line.group} · `}Recipe says</span><br />{name}</div>
      <div className="col-span-2 lg:col-span-1">
        {row.how === "new" ? <div className="grid grid-cols-2 gap-1.5"><div className="col-span-2"><Input aria-label="New ingredient name" value={row.newName} onChange={event => change({ newName: event.target.value })} /></div>
          <Select aria-label="New ingredient category" value={row.newCategory} onChange={event => change({ newCategory: event.target.value })}>{INGREDIENT_CATEGORIES.map(category => <option key={category}>{category}</option>)}</Select>
          <Select aria-label="Bought by" value={row.newUnit} onChange={event => change({ newUnit: event.target.value }, true)}>{ALL_UNITS.map(unit => <option key={unit} value={unit}>by the {unitLabel(unit)}</option>)}</Select></div>
          : <ComboPicker options={sorted} name={`match-${row.id}`} valueId={row.ref} defaultId={row.ref} selectOnTab ariaLabel={`Ingredient for ${name}`} placeholder="Search ingredients & sub-recipes…" onSelect={option => change(option ? { ref: option.id, how: "picked" } : { ref: "", how: "" }, !!option)} />}
      </div>
      <Input aria-label={`Amount of ${name}`} type="number" min="0" step="any" value={row.quantity} onChange={event => change({ quantity: event.target.value })} />
      <Select aria-label={`Unit for ${name}`} value={row.unit} onChange={event => change({ unit: event.target.value })}>{units.map(unit => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}</Select>
      <Input aria-label={`Prep note for ${name}`} value={row.note} placeholder="Prep note" onChange={event => change({ note: event.target.value })} />
      <span className="self-center text-right text-sm tabular-nums text-ink">{cost == null ? <span className="text-xs text-zinc-500">{target ? "No cost" : "—"}</span> : money(cost)}</span>
      <button type="button" className="self-center text-right text-xs text-safety-600 hover:underline" aria-label={`Leave out ${name}`} onClick={() => change({ skip: true })}>Leave out</button>
    </div>
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {issue ? <span className="text-watch-700">{issue}</span> : <span className="text-good-600">{row.how === "exact" ? "Same name" : row.how === "remembered" ? "Matched last time" : row.how === "new" ? "Will be added with no price or allergen tags yet" : "Confirmed"}</span>}
      {row.how === "guess" && <Button type="button" variant="secondary" className="px-2 py-0.5 text-xs" aria-label={`Yes, ${name} is ${resolved?.name}`} onClick={() => change({ how: "picked" }, true)}>Yes, that&apos;s it</Button>}
      {(row.how === "" || row.how === "guess") && <button type="button" className="text-action underline" onClick={() => change({ ref: "", how: "new" }, true)}>+ New ingredient</button>}
      {row.how === "new" && <button type="button" className="text-action underline" onClick={() => change({ how: "" })}>Pick an existing one instead</button>}
      {target?.kind === "recipe" && <Badge color="blue">Sub-recipe</Badge>}
      {target?.kind === "item" && resolved && !resolved.fits(row.unit) && <a href={`/items/${target.id}#ingredient-measurements`} target="_blank" rel="noreferrer" className="text-action underline">Set its weight per each or density ↗</a>}
      {combined && <span className="text-zinc-600">{combined}</span>}
    </div>
  </div>;
}
