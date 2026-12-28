import { byproductUseSelect } from "@/lib/recipes/byproducts";
import { measurementSelect, recipePurchaseQuantity } from "@/lib/ingredients/measurements";
import { PriceTrend } from "@/components/PriceTrend";
import { loadPriceTrends } from "@/lib/invoices/price-trends-data";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ByproductEditor } from "@/components/ByproductEditor";
import { ProteinNotice } from "@/components/ProteinNotice";
import { PriceTester, RecipeFormula, type FormulaRow } from "@/components/RecipeFormula";
import { missingProtein, proteinDismissed } from "@/lib/recipes/main-protein";
import { methodParts } from "@/lib/recipes/method-cues";
import { priceImpact } from "@/lib/recipes/price-impact";
import { missingAllergens } from "@/lib/recipes/recipe-problems";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import {
  recipeCost,
  buildPriceGapMap,
  lineCost,
  componentLineCost,
  componentBatchFactor,
  buildCostMap,
  priceFreshness,
  money,
  num,
  preciseNum,
} from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { allergenLabels, effectiveAllergens, inheritedAllergenSources, parseAllergens } from "@/lib/recipes/allergens";
import { Badge, Card, CardHeader, Field, Input, Select, TableScroll, Textarea } from "@/components/ui";
import { AllergenPicker } from "@/components/AllergenPicker";
import { DietSection } from "@/components/DietSection";
import { effectiveDiet } from "@/lib/recipes/diet";
import { AllergenBadges } from "@/components/AllergenBadges";
import { RecipeIngredientEditor } from "@/components/RecipeIngredientEditor";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { MethodEditor } from "@/components/MethodEditor";
import { splitMethodAndNotes, splitStep } from "@/lib/recipes/method";
import { savedRecipeValue } from "@/lib/recipes/recipe-form";
import { SubRecipeForm } from "../SubRecipeForm";
import { AddIngredientForm } from "../AddIngredientForm";
import {
  removeRecipeItem,
  updateRecipe,
  deleteRecipe,
  removeSubRecipe,
} from "../actions";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";
import { RecipeWorkspace, RecipeTabPanel, ScaledQuantity, ScaledCost, FormulaQuickAdd, DeleteRecipeForm } from "@/components/RecipeWorkspace";
import "./recipe-workspace.css";
import { LocalTime } from "@/components/LocalTime";
import { RecipeDependencyTree } from "@/components/RecipeDependencyTree";
import { loadDependencyData } from "@/lib/recipes/recipe-dependencies-data";
import { buildDependencyPlan, type ConsumerBranch } from "@/lib/recipes/recipe-dependencies";
import { InspectorLink } from "@/components/InspectorLink";
import { WorkspaceInspector } from "@/components/WorkspaceInspector";
import { labelReviewText } from "@/lib/recipes/label-review";
import { IngredientOptionsProvider } from "@/components/IngredientOptionsContext";

// One changelog row per recipe version: all the change entries recorded in
// that editing session, newest session first (input is already createdAt desc).
type ChangeEntry = {
  id: string;
  summary: string;
  detail: string | null;
  version: number;
  userName: string | null;
  createdAt: Date;
};

function groupChangesByVersion(changes: ChangeEntry[]) {
  const groups: { version: number; entries: ChangeEntry[] }[] = [];
  for (const c of changes) {
    const g = groups[groups.length - 1];
    if (g && g.version === c.version) g.entries.push(c);
    else groups.push({ version: c.version, entries: [c] });
  }
  return groups;
}

// Sum a session up into one headline, e.g. "Added 4 ingredients · Edited details".
function summarizeSession(entries: ChangeEntry[]): string {
  if (entries.length === 1) return entries[0].summary;
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.summary, (counts.get(e.summary) ?? 0) + 1);
  return Array.from(counts, ([summary, n]) => {
    if (n === 1) return summary;
    const m = summary.match(/^(Added|Updated|Removed) (ingredient|sub-recipe)$/);
    return m ? `${m[1]} ${n} ${m[2]}s` : summary;
  }).join(" · ");
}

function parseSteps(instructions: string | null): string[] {
  return (instructions ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/^\d+[.)]\s*/, ""))
    .filter(Boolean);
}

export default async function RecipeDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string | string[] }> }) {
  const [{ id }, { edit }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  // Recipes open read-only for everyone; managers and admins edit on purpose with ?edit=1.
  const editing = canEdit && edit === "1";

  const [recipe, items, found, dismissals, choices] = await Promise.all([
    prisma.recipe.findUnique({
      where: { id },
      include: {
        items: { include: { item: true }, orderBy: [{ sortOrder: "asc" }, { item: { name: "asc" } }] },
        byproductUses: byproductUseSelect,
        byproducts: { where: { active: true }, include: { uses: { select: { recipe: { select: { id: true, name: true } } } } }, orderBy: { name: "asc" } },
        checkDismissals: { select: { check: true, recipeName: true } },
        components: { include: { child: true }, orderBy: { child: { name: "asc" } } },
        changes: { orderBy: { createdAt: "desc" }, take: 25 },
      },
    }),
    editing ? prisma.item.findMany({ include: { vendor: { select: { name: true } } }, orderBy: { name: "asc" } }) : [],
    prisma.recipe.findMany({
      select: {
        id: true,
        name: true,
        category: true,
        yieldQty: true,
        yieldUnit: true,
        menuPrice: true,
        allergens: true,
        dietOverride: true,
        items: { select: { quantity: true, unit: true, item: { select: { id: true, category: true, vendorId: true, sku: true, priceUpdatedAt: true, allergenReviewedAt: true, name: true, allergens: true, diet: true, ...measurementSelect, unitCost: true, unit: true } } } },
        byproductUses: byproductUseSelect, components: { select: { childId: true, quantity: true, unit: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.allergenDismissal.findMany({ select: { itemId: true, allergen: true, itemName: true, vendorId: true, sku: true } }),
    editing ? prisma.recipeByproduct.findMany({ where: { recipeId: { not: id }, active: true }, select: { id: true, name: true, unit: true, recipe: { select: { name: true } } }, orderBy: { name: "asc" } }) : [],
  ]);

  if (!recipe) notFound();
  const dismissed = Map.groupBy(dismissals, (row) => row.itemId);
  const allRecipes = found.map((node) => ({ ...node, items: node.items.map((line) => ({ ...line, item: { ...line.item, allergenDismissals: dismissed.get(line.item.id) } })) }));
  const asOf = new Date();
  const dependencyData = await loadDependencyData(id, allRecipes.map(node => ({ ...node,
    items: node.items.map(line => ({ ...line, item: { ...line.item, priceUpdatedAt: line.item.priceUpdatedAt?.toISOString() ?? null } })),
  })));
  const priceTrends = await loadPriceTrends(recipe.items.map(line => line.item));

  const groupNames = [...new Set(recipe.items.map(line => line.groupName?.trim()).filter((name): name is string => !!name))];
  const gapMap = buildPriceGapMap(allRecipes.map(node => ({ id: node.id, components: node.components, byproductUses: node.byproductUses, items: node.items.map(({ item }) => ({ itemId: item.id, unitCost: item.unitCost, priceUpdatedAt: item.priceUpdatedAt, allergenReviewedAt: item.allergenReviewedAt })) })), asOf);
  const gap = gapMap.get(id);
  const costMap = buildCostMap(allRecipes);
  const byId = new Map(allRecipes.map((r) => [r.id, r]));

  const ingredientsCost = recipeCost(recipe.items);
  const subRecipesCost = recipe.components.reduce(
    (sum, c) => sum + componentLineCost(c, costMap, byId),
    0,
  );
  const totalCost = ingredientsCost + subRecipesCost;
  const costPlan = buildDependencyPlan(id, dependencyData.recipes, recipe.yieldQty, recipe.yieldUnit, asOf);
  const complete = costPlan?.complete === true && Number.isFinite(totalCost);
  const methodSteps = parseSteps(recipe.instructions);

  // Ingredient and sub-recipe tags are inherited; manual tags remain additive.
  const ownAllergens = parseAllergens(recipe.allergens);
  const inheritedAllergens = inheritedAllergenSources(recipe.id, byId);
  const effectiveAllergenKeys = effectiveAllergens(recipe.id, byId);
  const effectiveDietStatus = effectiveDiet(recipe.id, byId);
  const dietFromIngredients = effectiveDiet(recipe.id, new Map(byId).set(recipe.id, { ...byId.get(recipe.id)!, dietOverride: null }));
  const reviewNames = (ids: Iterable<string> | undefined) => [...(ids ?? [])].map(itemId => itemNames.get(itemId) ?? itemId).sort((a, b) => a.localeCompare(b));
  const dietSection = (editable: boolean) => <DietSection effective={effectiveDietStatus} fromIngredients={dietFromIngredients} override={recipe.dietOverride} note={recipe.dietOverrideNote}
    unreviewed={reviewNames(gap?.unreviewed)} reviewStale={reviewNames(gap?.reviewStale)} canEdit={editable} form="recipeForm" />;

  // Recipes available to add as sub-recipes (everything but this one).
  const subRecipeOptions = allRecipes.filter((r) => r.id !== recipe.id);

  const identity = {
    id: recipe.id, name: recipe.name, prodCode: recipe.prodCode, version: recipe.version,
    category: recipe.category, station: recipe.station, yieldQty: recipe.yieldQty,
    yieldUnit: recipe.yieldUnit, menuPrice: recipe.menuPrice,
  };
  const itemNames = new Map(allRecipes.flatMap(node => node.items.map(({ item }) => [item.id, item.name] as const)));
  const staleItems = [...(gap?.stale ?? [])].map(itemId => ({ id: itemId, name: itemNames.get(itemId) ?? itemId }));
  const subOptions = subRecipeOptions.map(r => ({ id: r.id, name: r.name, yieldQty: r.yieldQty, yieldUnit: r.yieldUnit, cost: costMap.get(r.id) ?? 0 }));
  const protein = proteinDismissed(recipe.name, recipe.checkDismissals) ? null : missingProtein(id, byId);
  const impact = (kind: "item" | "recipe", refId: string) => complete && !editing ? priceImpact(id, { kind, id: refId }, allRecipes, costMap) : null;
  const formula: FormulaRow[] = editing ? [] : [
    ...recipe.items.map((ri): FormulaRow => {
      const line = lineCost(ri), fresh = priceFreshness(ri.item.priceUpdatedAt, ri.item.unitCost, asOf);
      return { id: ri.id, kind: "item", refId: ri.item.id, name: ri.item.name, quantity: ri.quantity, unit: ri.unit, note: ri.note, group: ri.groupName,
        cost: fresh.unpriced || !line.converted ? null : line.cost,
        flag: fresh.unpriced ? "No price" : !line.converted ? `${unitLabel(ri.unit)} can’t convert to ${unitLabel(ri.item.unit)}` : null,
        purchased: ri.item.measurementReviewedAt ? { quantity: recipePurchaseQuantity(ri.quantity, ri.unit, ri.item), unit: ri.item.unit } : null,
        price: fresh.unpriced ? null : `${money(ri.item.unitCost, 5)} per ${unitLabel(ri.item.unit)}`, priceNote: fresh.unpriced ? null : fresh.stale ? "Over 90 days old" : fresh.label, old: fresh.stale,
        allergens: allergenLabels(parseAllergens(ri.item.allergens)), trend: priceTrends[ri.item.id] ?? null, impact: impact("item", ri.item.id) };
    }),
    ...recipe.components.map((c): FormulaRow => {
      const childDone = buildDependencyPlan(c.childId, dependencyData.recipes, c.child.yieldQty, c.child.yieldUnit, asOf)?.complete === true;
      const converts = componentBatchFactor(c.quantity, c.unit, c.child.yieldQty, c.child.yieldUnit).converted, old = !!gapMap.get(c.childId)?.stale.size;
      return { id: c.id, kind: "recipe", refId: c.childId, name: c.child.name, quantity: c.quantity, unit: c.unit, note: c.note, group: null,
        cost: childDone && converts ? componentLineCost(c, costMap, byId) : null,
        flag: !converts ? `${unitLabel(c.unit)} can’t convert to ${unitLabel(c.child.yieldUnit)}` : !childDone ? "This recipe can’t be costed yet" : null, purchased: null,
        price: childDone ? `${money((costMap.get(c.childId) ?? 0) / c.child.yieldQty, 5)} per ${unitLabel(c.child.yieldUnit)}` : null, priceNote: old ? "Has a price over 90 days old" : "Recipe made here", old,
        allergens: allergenLabels(effectiveAllergens(c.childId, byId)), trend: null, impact: impact("recipe", c.childId) };
    }),
    ...recipe.byproductUses.map((use): FormulaRow => ({ id: use.id, kind: "byproduct", refId: use.byproduct.recipeId, name: use.byproduct.name, quantity: use.quantity, unit: use.unit,
      note: [`Left over from ${byId.get(use.byproduct.recipeId)?.name ?? "another recipe"}`, use.note].filter(Boolean).join(", "), group: null, cost: null, flag: null, purchased: null, price: null, priceNote: null, old: false,
      allergens: allergenLabels(effectiveAllergens(use.byproduct.recipeId, byId)), trend: null, impact: null })),
  ];
  // One plate of the first dish that uses this recipe directly and has a menu price.
  const plate = allRecipes.flatMap((node) => (node.menuPrice ?? 0) > 0 && node.yieldQty > 0 && node.id !== id ? node.components.filter((line) => line.childId === id).map((line) => ({ node, line, batch: componentBatchFactor(line.quantity, line.unit, recipe.yieldQty, recipe.yieldUnit) })) : []).find(({ batch }) => batch.converted);
  const perPlate = plate ? { label: `Per plate, ${preciseNum(plate.line.quantity / plate.node.yieldQty)} ${unitLabel(plate.line.unit)}`, cost: totalCost * plate.batch.batches / plate.node.yieldQty, note: plate.node.name } : null;
  const linked = recipe.components.map(({ childId, quantity, unit }) => ({ childId, quantity, unit }));
  const details = <section id="recipe-details" className="mt-8 min-w-0">
            <h2 className="text-lg font-semibold tracking-[-0.02em]">Details</h2>
              {editing ? <div className="recipe-identity-fields space-y-4 pt-3">
                  <Section title="Identity">
                    <div className="space-y-3">
                      <Field label="Name">
                        <Input form="recipeForm" name="name" required defaultValue={recipe.name} />
                      </Field>
                      <Field label="Category">
                        <Select form="recipeForm" name="category" defaultValue={recipe.category}>
                          {!RECIPE_CATEGORIES.includes(recipe.category) && <option value={recipe.category}>{recipe.category}</option>}
                          {RECIPE_CATEGORIES.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Station">
                        <Input form="recipeForm" name="station" defaultValue={recipe.station ?? ""} placeholder="Garde Manger, Bar…" />
                      </Field>
                    </div>
                  </Section>

                  <Section title="Timing">
                    <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-3">
                      <Field label="Prep (min)">
                        <Input form="recipeForm" name="prepMinutes" type="number" min="0" defaultValue={recipe.prepMinutes ?? ""} placeholder="—" />
                      </Field>
                      <Field label="Cook (min)">
                        <Input form="recipeForm" name="cookMinutes" type="number" min="0" defaultValue={recipe.cookMinutes ?? ""} placeholder="—" />
                      </Field>
                      <Field label="Labor (min)" hint="Hands-on person-minutes per recipe yield.">
                        <Input form="recipeForm" name="productionPersonMinutes" type="number" min="0" step="0.1" defaultValue={recipe.productionPersonMinutes ?? ""} placeholder="—" />
                      </Field>
                    </div>
                  </Section>

                  <Section title="Production">
                    <Field label="Production Code" hint="Auto-generated, used in lot numbers. Frozen once it appears on a printed lot.">
                      <Input value={recipe.prodCode} disabled readOnly />
                    </Field>
                  </Section>


              </div> : <dl className="mt-1 divide-y divide-line-strong text-[15px]">
                <DetailRow label="Category" value={recipe.category} /><DetailRow label="Station" value={recipe.station} /><DetailRow label="Standard yield" value={`${num(recipe.yieldQty)} ${recipe.yieldUnit}`} />
                <DetailRow label="Prep" value={recipe.prepMinutes != null ? `${recipe.prepMinutes} min` : null} /><DetailRow label="Cook" value={recipe.cookMinutes != null ? `${recipe.cookMinutes} min` : null} />
                <DetailRow label="Production labor" value={recipe.productionPersonMinutes != null ? `${num(recipe.productionPersonMinutes)} person-min / standard yield` : null} /><DetailRow label="Prod. code" value={recipe.prodCode} />
              </dl>}
            {editing && <DeleteRecipeForm id={recipe.id} action={deleteRecipe} />}
          </section>;
  return (
    <WorkspaceInspector>
    <RecipeWorkspace key={recipe.id} recipe={identity} canEdit={canEdit} editing={editing} saved={savedRecipeValue(recipe, methodSteps, ownAllergens, inheritedAllergens.keys())}
      labelWarning={labelReviewText({ unreviewed: gap?.unreviewed.size ?? 0, overdue: gap?.reviewStale.size ?? 0 })}
      keeping={`${recipe.shelfLife || "Shelf life not recorded"}${recipe.holdLifeDays != null ? `, ${recipe.holdLifeDays} day hold` : ""}`} totalCost={totalCost} ingredientsCost={ingredientsCost} subRecipesCost={subRecipesCost} complete={complete}
      likelyMissing={missingAllergens(id, byId)} perPlate={perPlate} proteinWarning={protein && <ProteinNotice recipeId={id} word={protein} canEdit={canEdit} />}
      panel={<>
        {!editing && <PriceTester recipeId={id} rows={formula} total={complete ? totalCost : null} />}
        {!editing && recipe.byproducts.length > 0 && <section className="mt-8"><h2 className="text-lg font-semibold tracking-[-0.02em]">Save for other recipes</h2>
          <ul className="mt-1 divide-y divide-line-strong">{recipe.byproducts.map((row) => <li key={row.id} className="py-3"><span className="flex justify-between gap-4"><strong className="font-medium">{row.name}</strong><span><ScaledQuantity quantity={row.quantity} unit={row.unit} /></span></span>
            <span className="block text-sm text-muted">{[row.holdLifeDays != null ? `Keeps ${row.holdLifeDays} days` : null, row.storage].filter(Boolean).join(". ")}</span>
            <span className="block text-sm text-muted">{row.uses.length ? <>Used in {row.uses.map((use, i) => <span key={use.recipe.id}>{i > 0 && ", "}<Link href={`/recipes/${use.recipe.id}`} className="text-data underline underline-offset-4">{use.recipe.name}</Link></span>)}</> : "Not used in a recipe yet"}</span></li>)}</ul></section>}
        {!editing && <UsedIn branches={dependencyData.consumers.branches} />}
        {details}
      </>}
      allergens={ownAllergens} inheritedAllergens={[...inheritedAllergens.keys()]} staleItems={staleItems} saveAction={updateRecipe}>
      <RecipeTabPanel tab="formula"><IngredientOptionsProvider items={items}>
        <div className="min-w-0">
            {!editing ? <RecipeFormula rows={formula} total={complete ? totalCost : null} /> : <Card id="recipe-ingredients">
              <CardHeader><div className="flex items-center justify-between gap-2"><h2>Ingredients</h2><span className="font-normal text-muted">{recipe.items.length} raw, {recipe.components.length} sub-recipes</span></div></CardHeader>
              {<p className="border-b border-hairline px-4 py-2 text-sm text-muted">Ingredients and sub-recipes save on their own as you add, change or remove them. <strong>Save changes</strong> covers everything else.</p>}
              <TableScroll aria-label="Recipe formula">
                <table className="recipe-formula-table w-full text-sm">
                  <thead><tr><th>Ingredient</th><th className="text-right">Amount</th><th className="text-right">Price</th><th className="text-right">Cost</th>{editing && <th><span className="sr-only">Actions</span></th>}</tr></thead>
                  <tbody>
                    {!recipe.items.length && !recipe.components.length && <tr><td colSpan={editing ? 5 : 4} className="text-center text-zinc-500">{editing ? "Add a raw ingredient or sub-recipe to start the formula." : "No ingredients recorded."}</td></tr>}
                    {recipe.items.map(ri => {
                      const lc = lineCost(ri);
                      const freshness = priceFreshness(ri.item.priceUpdatedAt, ri.item.unitCost, asOf);
                      const purchased = ri.item.measurementReviewedAt ? recipePurchaseQuantity(ri.quantity, ri.unit, ri.item) : null;
                      return <tr key={ri.id} id={`formula-item-${ri.item.id}`} className="group">
                        <td>
                          <div className="flex flex-wrap items-center gap-2"><InspectorLink kind="item" id={ri.item.id} className="font-medium text-ink hover:underline">{ri.item.name}</InspectorLink></div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">{parseAllergens(ri.item.allergens).length > 0 && <AllergenBadges allergens={ri.item.allergens} />}{ri.note && <span className="text-xs text-zinc-500">{ri.note}</span>}{ri.groupName && <span className="text-xs text-gold">{ri.groupName}, {ri.sortOrder}</span>}</div>
                          {!lc.converted && <span title={ri.item.measurementReviewedAt ? "Reviewed ingredient conversion is unavailable; cost remains unknown." : `Can't convert ${unitLabel(ri.unit)} to ${unitLabel(ri.item.unit)} — cost assumes quantity is in ${unitLabel(ri.item.unit)}.`}><Badge color="amber">Unit mismatch</Badge></span>}
                        </td>
                        <td className="text-right tabular-nums"><ScaledQuantity quantity={ri.quantity} unit={ri.unit} />{ri.item.measurementReviewedAt && <span className="block text-xs text-zinc-500">Purchased: {purchased == null ? "Needs review" : <ScaledQuantity quantity={purchased} unit={ri.item.unit} purchased />}</span>}</td>
                        <td className="text-right text-xs">{freshness.unpriced ? <Badge color="amber">No price</Badge> : <><span className="tabular-nums">{money(ri.item.unitCost, 5)}/{unitLabel(ri.item.unit)}</span><span className={`mt-1 block text-xs ${freshness.stale ? "text-watch-700" : freshness.untracked ? "text-zinc-500" : "text-good-600"}`}>{freshness.stale ? <Badge color="amber">Over 90 days old</Badge> : freshness.label}</span>{priceTrends[ri.item.id] && <PriceTrend trend={priceTrends[ri.item.id]} />}</>}</td>
                        <td className="text-right font-medium"><ScaledCost value={freshness.unpriced ? null : lc.cost} share={complete && totalCost > 0 ? lc.cost / totalCost * 100 : null} /></td>
                        {editing && <td className="recipe-row-actions"><RecipeIngredientEditor recipeId={recipe.id} line={ri} groupNames={groupNames} /><form action={removeRecipeItem}><input type="hidden" name="id" value={ri.id} /><input type="hidden" name="recipeId" value={recipe.id} /><ConfirmSubmitButton message={`Remove ${ri.item.name} from ${recipe.name}?`} className="text-xs text-safety-600 hover:underline" aria-label={`Remove ${ri.item.name}`}>Remove</ConfirmSubmitButton></form></td>}
                      </tr>;
                    })}
                  </tbody>
                  <tbody id="recipe-sub-recipes">
                    {recipe.components.map(c => {
                      const childGap = gapMap.get(c.childId);
                      const childCost = componentLineCost(c, costMap, byId);
                      const childPlan = buildDependencyPlan(c.childId, dependencyData.recipes, c.child.yieldQty, c.child.yieldUnit, asOf);
                      const childComplete = childPlan?.complete === true;
                      return <tr key={c.id} className="group">
                        <td><div className="flex flex-wrap items-center gap-2"><InspectorLink kind="recipe" id={c.childId} className="font-medium text-ink hover:underline">{c.child.name}</InspectorLink><span className="recipe-type-badge">Sub-recipe</span></div><div className="mt-1 flex flex-wrap items-center gap-2"><AllergenBadges allergens={effectiveAllergens(c.childId, byId).join(",")} />{c.note && <span className="text-xs text-zinc-500">{c.note}</span>}</div>{!componentBatchFactor(c.quantity, c.unit, c.child.yieldQty, c.child.yieldUnit).converted && <Badge color="amber">Unit mismatch</Badge>}</td>
                        <td className="text-right tabular-nums"><ScaledQuantity quantity={c.quantity} unit={c.unit} /></td>
                        <td className="text-right text-xs">{money(childComplete ? (costMap.get(c.childId) ?? 0) / c.child.yieldQty : null, 5)}/{unitLabel(c.child.yieldUnit)}<span className="mt-1 block text-xs text-zinc-500">{childGap?.stale.size ? <Badge color="amber">Old price inside</Badge> : childComplete ? "Rolled-up cost" : "Needs review"}</span></td>
                        <td className="text-right font-medium"><ScaledCost value={childComplete ? childCost : null} share={complete && totalCost > 0 ? childCost / totalCost * 100 : null} /></td>
                        {editing && <td className="recipe-row-actions"><details><summary className="cursor-pointer text-xs text-gold">Edit</summary><SubRecipeForm parentId={recipe.id} options={subOptions} linked={linked} initialChildId={c.childId} /></details><form action={removeSubRecipe}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="parentId" value={recipe.id} /><ConfirmSubmitButton message={`Remove ${c.child.name} from ${recipe.name}?`} className="text-xs text-safety-600 hover:underline" aria-label={`Remove ${c.child.name}`}>Remove</ConfirmSubmitButton></form></td>}
                      </tr>;
                    })}
                  </tbody>
                  <tfoot><tr><td colSpan={3}>{complete ? "Batch cost" : "Batch cost, incomplete"}</td><td className="text-right"><ScaledCost value={complete ? totalCost : null} /></td>{editing && <td />}</tr></tfoot>
                </table>
              </TableScroll>
              {editing && <FormulaQuickAdd raw={<AddIngredientForm recipeId={recipe.id} groupNames={groupNames} nextSortOrder={Math.max(-1, ...recipe.items.map(line => line.sortOrder)) + 1} items={items.filter(item => !recipe.items.some(line => line.itemId === item.id))} />} subRecipe={<SubRecipeForm parentId={recipe.id} linked={linked} options={subOptions} />} />}
            </Card>}
            <section id="recipe-method" className="mt-8">
              <h2 className="mb-3 text-lg font-semibold tracking-[-0.02em]">Method</h2>
              {editing ? <MethodEditor initialSteps={methodSteps} /> : <MethodSteps instructions={recipe.instructions} />}
            </section>
            {editing && <ByproductEditor recipeId={id} recipeName={recipe.name} choices={choices.map((row) => ({ id: row.id, name: row.name, unit: row.unit, makerName: row.recipe.name }))}
              made={recipe.byproducts.map(({ id, name, quantity, unit, holdLifeDays, storage, uses }) => ({ id, name, quantity, unit, holdLifeDays, storage, usedBy: uses.map((use) => use.recipe.name) }))}
              used={recipe.byproductUses.map((use) => ({ id: use.id, byproductId: use.byproduct.id, name: use.byproduct.name, makerName: byId.get(use.byproduct.recipeId)?.name ?? "another recipe", quantity: use.quantity, unit: use.unit, note: use.note }))} />}
        </div>
      </IngredientOptionsProvider></RecipeTabPanel>
      <RecipeTabPanel tab="dependencies"><RecipeDependencyTree rootId={id} {...dependencyData} asOf={asOf.toISOString()} /></RecipeTabPanel>
      <RecipeTabPanel tab="compliance"><Card><CardHeader><h2>Food safety, allergens and storage</h2></CardHeader><div className="p-4 sm:p-5">
        {editing ? <div className="recipe-compliance-fields">
                  <Section title="Safety & Storage">
                    <div className="space-y-3">
                      <Field label="Critical / Food Safety" hint="HACCP critical limits — put each point on its own line for clarity.">
                        <Textarea form="recipeForm" name="criticalNotes" rows={3} defaultValue={recipe.criticalNotes ?? ""} placeholder={"Cook to 165°F internal\nHold above 140°F\nDiscard after 4 hrs in danger zone"} />
                      </Field>
                      <div>
                        <AllergenPicker form="recipeForm" selected={ownAllergens} inherited={inheritedAllergens} />
                        <p className="mt-2 text-xs text-zinc-500">Ingredient and sub-recipe tags are inherited automatically. Select any additional allergens here.</p>
                      </div>
                      {dietSection(true)}
                      <Field label="Storage Instructions" hint="One step per line so it's easy to follow on the line.">
                        <Textarea form="recipeForm" name="storage" rows={3} defaultValue={recipe.storage ?? ""} placeholder={"Cool rapidly to 41°F within 4 hrs\nStore covered & labeled, FIFO\nKeep below 40°F"} />
                      </Field>
                      <Field label="Shelf Life">
                        <Input form="recipeForm" name="shelfLife" defaultValue={recipe.shelfLife ?? ""} placeholder="3 days refrigerated" />
                      </Field>
                      <Field label="Hold Life (days)" hint="Drives the use-by date printed on cook packets. Leave blank if N/A.">
                        <Input form="recipeForm" name="holdLifeDays" type="number" min="0" defaultValue={recipe.holdLifeDays ?? ""} placeholder="—" />
                      </Field>
                    </div>
                  </Section>


        </div> : <><dl className="max-w-3xl space-y-4 text-sm"><DetailRow label="Critical / Food Safety" value={recipe.criticalNotes} multiline /><DetailRow label="Allergens" value={allergenLabels(effectiveAllergenKeys) || (gap?.unreviewed.size || gap?.reviewStale.size ? "Not verified" : "None tagged")} multiline /><DetailRow label="Storage Instructions" value={recipe.storage} multiline /><DetailRow label="Shelf Life" value={recipe.shelfLife} /><DetailRow label="Hold Life (days)" value={recipe.holdLifeDays != null ? `${recipe.holdLifeDays} days` : null} /></dl><div className="mt-4 max-w-3xl">{dietSection(false)}</div></>}
      </div></Card></RecipeTabPanel>
      <RecipeTabPanel tab="history">
      {/* Changelog — one row per version (editing session) */}
      <Card id="recipe-history" className="scroll-mt-20">
        <CardHeader><h2>Changelog</h2></CardHeader>
        {recipe.changes.length === 0 ? (
          <p className="p-4 text-sm text-zinc-500">No changes recorded yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {groupChangesByVersion(recipe.changes).map((g) => {
              const latest = g.entries[0];
              const editors = Array.from(
                new Set(g.entries.map((e) => e.userName).filter(Boolean)),
              ) as string[];
              return (
                <li key={`${g.version}-${latest.id}`} className="flex items-start gap-3 px-4 py-3">
                  <Badge>v{g.version}</Badge>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="text-sm font-medium text-zinc-800">{summarizeSession(g.entries)}</p>
                      <p className="text-muted">
                        <LocalTime date={latest.createdAt} />
                      </p>
                    </div>
                    {g.entries.length === 1 ? (
                      latest.detail && (
                        <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-zinc-500">
                          {latest.detail}
                        </p>
                      )
                    ) : (
                      <ul className="mt-1 space-y-0.5">
                        {g.entries.map((e) => (
                          <li key={e.id} className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-500">
                            {e.detail ? (e.detail.includes("\n") ? `${e.summary}:\n${e.detail}` : `${e.summary} — ${e.detail}`) : e.summary}
                          </li>
                        ))}
                      </ul>
                    )}
                    {editors.length > 0 && (
                      <p className="mt-0.5 text-xs text-zinc-500">by {editors.join(", ")}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      </RecipeTabPanel>
    </RecipeWorkspace>
    </WorkspaceInspector>
  );
}

// The steps a cook follows, split from migrated kitchen notes the same way the recipe card prints them.
function MethodSteps({ instructions }: { instructions: string | null }) {
  const { steps, notes } = splitMethodAndNotes(instructions);
  const text = (step: string) => methodParts(step).map((part, i) => part.strong ? <b key={i} className="font-semibold">{part.text}</b> : part.text);
  return <div>
    {!steps.length ? <p className="text-muted">No method recorded.</p> : <ol className="space-y-3.5">{steps.map((step, i) => {
      const { action, detail } = splitStep(step);
      return <li key={i} className="grid max-w-[46rem] grid-cols-[1.75rem_minmax(0,1fr)] leading-relaxed"><span className="text-muted">{i + 1}</span><span>{action && <><b className="font-semibold">{/[.!?]$/.test(action) ? action : `${action}.`}</b>{" "}</>}{text(detail)}</span></li>;
    })}</ol>}
    {notes.length > 0 && <div className="mt-6 border-t border-line pt-4"><h3 className="font-semibold">Kitchen notes</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-muted">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul></div>}
  </div>;
}

// Every dish, menu and event this recipe reaches, however deep it's nested.
function UsedIn({ branches }: { branches: ConsumerBranch[] }) {
  const rows = new Map<string, { name: string; href: string; detail: string; via: string | null }>();
  const walk = (list: ConsumerBranch[], via: string | null) => { for (const branch of list) {
    if (!rows.has(branch.key) && !branch.key.endsWith(":cycle")) rows.set(branch.key, { name: branch.name, href: branch.href, detail: branch.detail.split(" · ").slice(0, 2).join(", "), via });
    walk(branch.children, branch.name);
  } };
  walk(branches, null);
  const all = [...rows.entries()], shown = all.slice(0, 12);
  return <section aria-label="Used in" className="mt-8"><h2 className="text-lg font-semibold tracking-[-0.02em]">Used in</h2>
    {!all.length ? <p className="mt-1 text-muted">Nothing uses this recipe yet.</p> : <ul className="mt-1">{shown.map(([key, row]) => <li key={key} className="border-b border-line-strong"><Link href={row.href} className="flex min-h-13 flex-wrap items-center justify-between gap-x-4 py-2.5 hover:bg-selected"><span className="font-medium">{row.name}</span><span className="text-sm text-muted">{row.via ? `Through ${row.via}` : row.detail}</span></Link></li>)}</ul>}
    {all.length > shown.length && <p className="mt-2 text-sm text-muted">And {all.length - shown.length} more under Cost Rollup &amp; Dependencies.</p>}
  </section>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-hairline pt-4">
      <p className="mb-3 font-semibold">{title}</p>
      {children}
    </div>
  );
}

function DetailRow({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value?: string | null;
  multiline?: boolean;
}) {
  if (!value) return null;
  // Free-text fields (storage, food safety) can run several lines — stack the
  // label above a left-aligned block that preserves the entered line breaks.
  if (multiline) {
    return (
      <div>
        <dt className="text-muted">{label}</dt>
        <dd className="mt-1 whitespace-pre-wrap leading-relaxed text-zinc-800">{value}</dd>
      </div>
    );
  }
  return (
    <div className="flex justify-between gap-3 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
