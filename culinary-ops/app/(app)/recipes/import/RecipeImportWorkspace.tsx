"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ComboPicker, type ComboOption } from "@/components/ComboPicker";
import { RecipePicker } from "@/components/RecipePicker";
import { Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";
import { INGREDIENT_CATEGORIES } from "@/lib/ingredients/ingredient-fields";
import { allergenLabels } from "@/lib/recipes/allergens";
import { money } from "@/lib/recipes/costing";
import { splitStep } from "@/lib/recipes/method";
import { RECIPE_IMPORT_INSTRUCTIONS } from "@/lib/recipes/recipe-import-prompt";
import {
  lineUnitWorks, matchIngredient, matchSubRecipe, methodText, parseRecipeImport, recipeNotes,
  type CatalogItem, type ImportedRecipe, type LineDecision, type MatchKind,
} from "@/lib/recipes/recipe-import";
import { canonicalUnit, UNIT_OPTIONS, unitFamily, unitLabel } from "@/lib/recipes/units";
import { importRecipe } from "./actions";

type Item = CatalogItem & { category: string; unitCost: number };
type Recipe = { id: string; name: string; yieldUnit: string; yieldQty: number; prodCode: string };

type LineState = {
  mode: "match" | "create" | "skip";
  kind: MatchKind;
  itemId: string;
  suggestions: string[];
  qty: string;
  unit: string;
  newName: string;
  newCategory: string;
  purchaseUnit: string;
};

const ALL_UNITS = UNIT_OPTIONS.flatMap((group) => group.units);

// A new ingredient's purchase unit starts in the same family as the recipe
// line, so the line converts without needing a density or each-weight.
function defaultPurchaseUnit(lineUnit: string) {
  const family = unitFamily(lineUnit);
  return family === "weight" ? "lb" : family === "volume" ? "gallon" : family === "count" ? "each" : canonicalUnit(lineUnit);
}

function initialLines(recipe: ImportedRecipe, items: Item[]): LineState[] {
  return recipe.ingredients.map((ingredient) => {
    const match = matchIngredient(ingredient.name, items);
    return {
      // With near-name suggestions, ask for a pick rather than risk a duplicate ingredient.
      mode: match.itemId || match.suggestions.length ? "match" : "create",
      kind: match.kind,
      itemId: match.itemId ?? "",
      suggestions: match.suggestions,
      qty: String(ingredient.qty),
      unit: canonicalUnit(ingredient.unit),
      newName: ingredient.name,
      newCategory: "Other",
      purchaseUnit: defaultPurchaseUnit(ingredient.unit),
    };
  });
}

export function RecipeImportWorkspace({ items, recipes }: { items: Item[]; recipes: Recipe[] }) {
  const router = useRouter();
  const [pasted, setPasted] = useState("");
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [review, setReview] = useState<{ recipe: ImportedRecipe; warnings: string[]; text: string } | null>(null);
  const [category, setCategory] = useState("Other");
  const [lines, setLines] = useState<LineState[]>([]);
  const [subs, setSubs] = useState<(string | null)[]>([]);
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const itemOptions: ComboOption[] = useMemo(() => items.map((item) => ({
    id: item.id, label: item.name, meta: `${money(item.unitCost, 5)} / ${item.unit}`, keywords: item.category,
  })), [items]);

  function startReview() {
    const result = parseRecipeImport(pasted);
    setServerErrors([]);
    if (!result.ok) { setParseErrors(result.errors); setReview(null); return; }
    setParseErrors([]);
    setReview({ recipe: result.recipe, warnings: result.warnings, text: pasted });
    setCategory(result.recipe.category && RECIPE_CATEGORIES.includes(result.recipe.category) ? result.recipe.category : "Other");
    setLines(initialLines(result.recipe, items));
    setSubs(result.recipe.subRecipes.map((sub) => matchSubRecipe(sub.name, recipes)));
  }

  const update = (index: number, patch: Partial<LineState>) => setLines((all) => all.map((line, i) => i === index ? { ...line, ...patch } : line));

  // What still stops the import, per line. Shown inline and summed above the button.
  const problems = lines.map((line) => {
    const qty = Number(line.qty);
    if (line.mode === "skip") return null;
    if (!Number.isFinite(qty) || qty < 0 || line.qty.trim() === "") return "Enter a quantity.";
    if (line.mode === "match") {
      const item = itemById.get(line.itemId);
      if (!item) return "Pick a catalog ingredient, create a new one, or skip.";
      if (!lineUnitWorks(line.unit, item)) return `${unitLabel(line.unit)} doesn't convert to ${item.name}'s purchase unit (${item.unit}). Pick another unit and adjust the quantity.`;
      return null;
    }
    if (!line.newName.trim()) return "Name the new ingredient.";
    if (!lineUnitWorks(line.unit, { id: "", name: line.newName, unit: line.purchaseUnit })) return `${unitLabel(line.unit)} doesn't convert to a purchase unit of ${unitLabel(line.purchaseUnit)}.`;
    return null;
  });
  const blocking = problems.filter(Boolean).length;
  const existing = review ? recipes.find((r) => r.name.trim().toLowerCase() === review.recipe.name.trim().toLowerCase()) : null;

  async function submit() {
    if (!review || blocking || saving) return;
    const decisions: LineDecision[] = lines.map((line) => line.mode === "skip" ? { action: "skip" }
      : line.mode === "match" ? { action: "match", itemId: line.itemId, qty: Number(line.qty), unit: line.unit }
      : { action: "create", name: line.newName.trim(), category: line.newCategory, purchaseUnit: line.purchaseUnit, qty: Number(line.qty), unit: line.unit });
    setSaving(true); setServerErrors([]);
    try {
      const result = await importRecipe({ pasted: review.text, category, lines: decisions, subRecipes: subs });
      if (result.ok) { router.push(`/recipes/${result.recipeId}`); return; }
      setServerErrors(result.errors);
    } catch {
      setServerErrors(["Connection interrupted. Check Recipes before retrying, in case it was saved."]);
    }
    setSaving(false);
  }

  async function copyInstructions() {
    try { await navigator.clipboard.writeText(RECIPE_IMPORT_INSTRUCTIONS); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setCopied(false); }
  }

  return (
    <div className="space-y-5">
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-action">Set up the import GPT</summary>
        <Card className="mt-2 space-y-3 p-4">
          <ol className="list-decimal space-y-1 pl-5 text-zinc-700">
            <li>In ChatGPT, create a custom GPT (for example &ldquo;Recipe → Import JSON&rdquo;) and paste the instructions below into its Instructions box.</li>
            <li>Download the catalog list and upload it under Knowledge, so it uses your exact ingredient and house-recipe names. Re-download it now and then as the catalog grows.</li>
            <li>After you approve a recipe from your recipe agent, paste it into the GPT. Copy its JSON answer and paste it here.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={copyInstructions}>{copied ? "Copied" : "Copy GPT instructions"}</Button>
            <a href="/recipes/import/catalog" download className="inline-flex items-center rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm font-medium text-ink hover:border-zinc-400">Download catalog list</a>
          </div>
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-sm border border-hairline bg-zinc-50 p-3 text-xs">{RECIPE_IMPORT_INSTRUCTIONS}</pre>
        </Card>
      </details>

      <Card className="space-y-3 p-4">
        <Field label="Recipe JSON" hint="Paste the GPT's whole answer; the ```json block and any Check: line after it are fine.">
          <Textarea aria-label="Recipe JSON" value={pasted} onChange={(event) => setPasted(event.target.value)} rows={review ? 4 : 14} className="font-mono text-xs" placeholder='{ "format": "culinary-ops.recipe.v1", "name": "…", … }' />
        </Field>
        <Button type="button" onClick={startReview}>{review ? "Re-read paste" : "Review import"}</Button>
        {parseErrors.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 rounded-md border border-watch-300 bg-watch-50 py-2 pl-8 pr-4 text-sm text-watch-900">
            {parseErrors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        )}
      </Card>

      {review && (
        <>
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-ink">{review.recipe.name}</h2>
              <span className="text-sm text-zinc-600">Yields {review.recipe.yield.qty} {unitLabel(canonicalUnit(review.recipe.yield.unit))}{review.recipe.station ? ` · ${review.recipe.station}` : ""}</span>
            </div>
            {existing && <p className="rounded-md border border-watch-300 bg-watch-50 px-3 py-2 text-sm text-watch-900">A recipe named <Link className="underline" href={`/recipes/${existing.id}`}>{existing.name}</Link> already exists. Importing creates a second recipe; it doesn&apos;t update that one.</p>}
            {review.warnings.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-watch-700">{review.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Category">
                <Select value={category} onChange={(event) => setCategory(event.target.value)}>
                  {RECIPE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </Select>
              </Field>
              <dl className="text-sm sm:col-span-2 grid grid-cols-2 gap-x-4 gap-y-1 text-zinc-700">
                <dt className="text-zinc-500">Prep / cook</dt><dd>{review.recipe.prepMinutes ?? "—"} / {review.recipe.cookMinutes ?? "—"} min</dd>
                <dt className="text-zinc-500">Labor (person-min)</dt><dd>{review.recipe.productionPersonMinutes ?? "—"}</dd>
                <dt className="text-zinc-500">Hold life</dt><dd>{review.recipe.holdLifeDays != null ? `${review.recipe.holdLifeDays} days` : "—"}</dd>
                <dt className="text-zinc-500">Shelf life</dt><dd>{review.recipe.shelfLife ?? "—"}</dd>
                <dt className="text-zinc-500">Allergens (recipe)</dt><dd>{allergenLabels(review.recipe.allergens) || "From ingredients only"}</dd>
                <dt className="text-zinc-500">Menu price</dt><dd>{review.recipe.menuPrice != null ? money(review.recipe.menuPrice) : "—"}</dd>
              </dl>
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="mb-1 font-semibold text-ink">Ingredients</h3>
            <p className="mb-3 text-sm text-zinc-600">Each line needs a catalog ingredient. New ingredients are created unpriced and show up in Cleanup until a price is entered.</p>
            <ol className="divide-y divide-zinc-100">
              {review.recipe.ingredients.map((ingredient, index) => {
                const line = lines[index];
                if (!line) return null;
                const item = itemById.get(line.itemId);
                const unitChoices = line.mode === "match" && item
                  ? [...new Set([line.unit, item.unit, ...ALL_UNITS])].filter((u) => lineUnitWorks(u, item))
                  : ALL_UNITS;
                const units = unitChoices.includes(line.unit) ? unitChoices : [line.unit, ...unitChoices];
                return (
                  <li key={index} className="space-y-2 py-3" data-testid="import-line">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium text-ink">{ingredient.qty} {ingredient.unit} {ingredient.name}</span>
                      {ingredient.prep && <span className="text-zinc-500">— {ingredient.prep}</span>}
                      {ingredient.group && <Badge>{ingredient.group}</Badge>}
                      {line.mode === "match" && line.itemId && line.kind === "exact" && <Badge color="green">Matched</Badge>}
                      {line.mode === "match" && line.itemId && line.kind === "likely" && <Badge color="blue">Likely match — check</Badge>}
                      {line.mode === "match" && line.itemId && line.kind === "none" && <Badge color="blue">Picked</Badge>}
                      {line.mode === "create" && <Badge color="amber">New ingredient</Badge>}
                      {line.mode === "skip" && <Badge>Skipped</Badge>}
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="w-36">
                        <Field label="Action">
                          <Select aria-label={`Action for ${ingredient.name}`} value={line.mode} onChange={(event) => update(index, { mode: event.target.value as LineState["mode"] })}>
                            <option value="match">Use catalog</option>
                            <option value="create">Create new</option>
                            <option value="skip">Skip</option>
                          </Select>
                        </Field>
                      </div>
                      {line.mode === "match" && (
                        <div className="min-w-[220px] flex-1">
                          <Field label="Catalog ingredient">
                            <ComboPicker options={itemOptions} name={`item-${index}`} valueId={line.itemId} defaultId={line.itemId} ariaLabel={`Catalog ingredient for ${ingredient.name}`} placeholder="Search ingredients…"
                              onSelect={(option) => update(index, { itemId: option?.id ?? "", kind: option ? "none" : line.kind })} />
                          </Field>
                        </div>
                      )}
                      {line.mode === "create" && (
                        <>
                          <div className="min-w-[180px] flex-1"><Field label="New ingredient name"><Input aria-label={`New ingredient name for ${ingredient.name}`} value={line.newName} onChange={(event) => update(index, { newName: event.target.value })} /></Field></div>
                          <div className="w-40"><Field label="Ingredient category"><Select value={line.newCategory} onChange={(event) => update(index, { newCategory: event.target.value })}>{INGREDIENT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field></div>
                          <div className="w-28"><Field label="Bought by"><Select aria-label={`Purchase unit for ${ingredient.name}`} value={line.purchaseUnit} onChange={(event) => update(index, { purchaseUnit: event.target.value })}>{[...new Set([line.purchaseUnit, ...ALL_UNITS])].map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}</Select></Field></div>
                        </>
                      )}
                      {line.mode !== "skip" && (
                        <>
                          <div className="w-24"><Field label="Qty"><Input aria-label={`Quantity for ${ingredient.name}`} type="number" step="any" min="0" value={line.qty} onChange={(event) => update(index, { qty: event.target.value })} /></Field></div>
                          <div className="w-28"><Field label="Unit"><Select aria-label={`Unit for ${ingredient.name}`} value={line.unit} onChange={(event) => update(index, { unit: event.target.value })}>{units.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}</Select></Field></div>
                        </>
                      )}
                    </div>
                    {line.mode === "match" && !line.itemId && line.suggestions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-xs text-zinc-600">
                        Did you mean:
                        {line.suggestions.map((id) => (
                          <button key={id} type="button" className="rounded-full border border-hairline px-2 py-0.5 text-action hover:bg-action-soft" onClick={() => update(index, { itemId: id, kind: "none" })}>{itemById.get(id)?.name}</button>
                        ))}
                      </div>
                    )}
                    {problems[index] && <p className="text-xs text-safety-600">{problems[index]}</p>}
                  </li>
                );
              })}
            </ol>
          </Card>

          {review.recipe.subRecipes.length > 0 && (
            <Card className="p-4">
              <h3 className="mb-1 font-semibold text-ink">Sub-recipes</h3>
              <p className="mb-3 text-sm text-zinc-600">Link each to an existing house recipe, or leave it out. Quantities are in that recipe&apos;s yield unit.</p>
              <ol className="divide-y divide-zinc-100">
                {review.recipe.subRecipes.map((sub, index) => {
                  const picked = recipes.find((r) => r.id === subs[index]);
                  return (
                    <li key={index} className="flex flex-wrap items-end gap-3 py-3">
                      <div className="text-sm"><span className="font-medium text-ink">{sub.qty} {sub.unit} {sub.name}</span>{sub.note && <span className="text-zinc-500"> — {sub.note}</span>}</div>
                      <div className="min-w-[220px] flex-1">
                        <Field label="House recipe">
                          <RecipePicker key={`${index}-${subs[index] ?? "none"}`} recipes={recipes} name={`sub-${index}`} defaultId={subs[index] ?? ""} onSelect={(r) => setSubs((all) => all.map((v, i) => i === index ? r?.id ?? null : v))} />
                        </Field>
                      </div>
                      {picked ? <Badge color="green">Yields {picked.yieldQty} {unitLabel(picked.yieldUnit)}</Badge> : <Badge>Left out</Badge>}
                      {subs[index] && <Button type="button" variant="secondary" onClick={() => setSubs((all) => all.map((v, i) => i === index ? null : v))}>Leave out</Button>}
                    </li>
                  );
                })}
              </ol>
            </Card>
          )}

          <Card className="p-4">
            <h3 className="mb-2 font-semibold text-ink">Method</h3>
            {methodText(review.recipe.method) ? (
              <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-700">
                {methodText(review.recipe.method)!.split("\n").map((step, i) => {
                  const { action, detail } = splitStep(step);
                  return <li key={i}>{action && <strong>{action}</strong>}{action && detail ? " — " : ""}{detail}</li>;
                })}
              </ol>
            ) : <p className="text-sm text-zinc-500">No method steps.</p>}
            {recipeNotes(review.recipe).length > 0 && (
              <div className="mt-3 text-sm">
                <h4 className="font-medium text-ink">Notes <span className="font-normal text-zinc-500">(saved after the method; cards print them as notes)</span></h4>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-zinc-700">{recipeNotes(review.recipe).map((note, i) => <li key={i}>{note}</li>)}</ul>
              </div>
            )}
            {(review.recipe.storage || review.recipe.criticalNotes) && (
              <dl className="mt-3 space-y-1 text-sm">
                {review.recipe.criticalNotes && <><dt className="font-medium text-ink">Critical notes</dt><dd className="whitespace-pre-line text-zinc-700">{review.recipe.criticalNotes}</dd></>}
                {review.recipe.storage && <><dt className="font-medium text-ink">Storage</dt><dd className="whitespace-pre-line text-zinc-700">{review.recipe.storage}</dd></>}
              </dl>
            )}
          </Card>

          <div className="space-y-2">
            {serverErrors.length > 0 && (
              <ul role="alert" className="list-disc space-y-1 rounded-md border border-watch-300 bg-watch-50 py-2 pl-8 pr-4 text-sm text-watch-900">
                {serverErrors.map((error) => <li key={error}>{error}</li>)}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={submit} disabled={blocking > 0 || saving}>{saving ? "Importing…" : "Import recipe"}</Button>
              {blocking > 0 && <span className="text-sm text-safety-600">{blocking} ingredient line{blocking === 1 ? "" : "s"} still need{blocking === 1 ? "s" : ""} attention.</span>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
