import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { allergenReview, money, priceFreshness, PRICE_STALE_DAYS } from "@/lib/recipes/costing";
import { allergenLabels, parseAllergens } from "@/lib/recipes/allergens";
import { dismissedAllergens, hintSelect } from "@/lib/recipes/allergen-suggestions";
import { parseDiet } from "@/lib/recipes/diet";
import { splitMethodAndNotes } from "@/lib/recipes/method";
import { measurementSelect } from "@/lib/ingredients/measurements";
import { duplicateIngredientGroups } from "@/lib/ingredients/ingredient-cleanup";
import { nameHasNotes, similarCategoryGroups, stepLooksClipped, unitProblems } from "@/lib/cleanup/cleanup-checks";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { clearOldInventoryRecords, moveIngredientCategory } from "./actions";
import { countRetiredRecords } from "@/lib/cleanup/retired-records";
import { labelTags } from "@/lib/cleanup/label-tags";
import { otherRecipeCategories } from "@/lib/recipes/recipe-categories";
import { LabelReview } from "./LabelReview";
import { RecipeCategories } from "./RecipeCategories";
import { OldRecordsClear } from "@/components/OldRecordsClear";
import { ingredientUsageSelect } from "@/lib/ingredients/ingredient-replacement";
import { ingredientIntegrity } from "@/lib/dashboard/morning-pulse";
import { isIngredientInUse } from "@/lib/ingredients/ingredient-scope";
import { IngredientMergePicker } from "@/components/IngredientMergePicker";

// One place for everything that makes food cost, allergen lines, pull lists
// or printed recipe cards wrong. Most-used first; every row links to the fix.

const GRAIN_HINT = /\b(barley|rye|malt|malted|beer|ale|lager|stout|porter|ipa|pilsner|amber|seitan|spelt|farro|bulgur|semolina|couscous)\b/i;
const LIST_LIMIT = 60;
type Query = { all?: string | string[]; moved?: string; from?: string; to?: string; source?: string; merged?: string; oldRecords?: string; count?: string };

export default async function CleanupPage({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const isAdmin = hasRole(user, "ADMIN");
  const query = await searchParams;
  const oldRecords = isAdmin ? await countRetiredRecords(prisma) : null;
  const showAll = query.all === "1";
  const [items, recipes, lines] = await Promise.all([
    prisma.item.findMany({
      select: { id: true, name: true, category: true, allergens: true, diet: true, allergenReviewedAt: true, unitCost: true, unit: true, priceUpdatedAt: true, sku: true, gcode: true, vendorId: true, allergenDismissals: hintSelect.allergenDismissals, vendor: { select: { name: true } }, _count: { select: ingredientUsageSelect } },
      orderBy: { name: "asc" },
    }),
    prisma.recipe.findMany({ select: { id: true, name: true, category: true, instructions: true }, orderBy: { name: "asc" } }),
    prisma.recipeItem.findMany({
      select: { quantity: true, unit: true, recipe: { select: { id: true, name: true } }, item: { select: { id: true, name: true, unit: true, ...measurementSelect } } },
    }),
  ]);
  const now = new Date();
  const byUse = <T extends { item: { name: string; _count: { recipeItems: number } } }>(a: T, b: T) =>
    b.item._count.recipeItems - a.item._count.recipeItems || a.item.name.localeCompare(b.item.name);
  const limit = <T,>(list: T[]) => showAll ? list : list.slice(0, LIST_LIMIT);

  // Allergens & diet
  const review = items.map((item) => ({ item, status: allergenReview(item.allergenReviewedAt, now) }))
    .filter(({ status }) => status.unreviewed || status.stale).sort(byUse);
  const untagged = items.filter((item) => !parseDiet(item.diet)).length;
  const glutenCheck = items.filter((item) => GRAIN_HINT.test(item.name) && !parseAllergens(item.allergens).includes("gluten"));
  // Prices: only ingredients a recipe uses affect food cost.
  const priced = items.filter((item) => item._count.recipeItems > 0)
    .map((item) => ({ item, price: priceFreshness(item.priceUpdatedAt, item.unitCost, now) }));
  const missingPrice = priced.filter(({ price }) => price.unpriced).sort(byUse);
  const stalePrice = priced.filter(({ price }) => price.stale).sort(byUse);
  // Duplicates
  const duplicates = duplicateIngredientGroups(items);
  const categoryCounts = new Map<string, number>();
  for (const item of items) categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1);
  const categoryGroups = similarCategoryGroups([...categoryCounts.keys()]);
  // Units
  const units = unitProblems(lines.map((line) => ({ recipeId: line.recipe.id, recipeName: line.recipe.name, quantity: line.quantity, unit: line.unit, item: line.item })));
  // Recipes & names
  const methods = recipes.map((recipe) => ({ recipe, steps: splitMethodAndNotes(recipe.instructions).steps }));
  const noMethod = methods.filter(({ steps }) => steps.length === 0).map(({ recipe }) => recipe);
  const clipped = methods.map(({ recipe, steps }) => ({ recipe, steps: steps.map((text, i) => ({ n: i + 1, text })).filter(({ text }) => stepLooksClipped(text)) }))
    .filter(({ steps }) => steps.length);
  const otherCategories = otherRecipeCategories(recipes);
  const noisyNames = items.filter((item) => nameHasNotes(item.name));
  // Folded in from the old /items/cleanup page (roadmap 3.10).
  const usage = (item: (typeof items)[number]) => Object.values(item._count).reduce((sum, count) => sum + count, 0);
  const unused = items.filter((item) => usage(item) === 0);
  const integrity = items.filter((item) => isIngredientInUse(item._count)).map((item) => ({ item, issues: ingredientIntegrity(item) }))
    .filter(({ issues }) => issues.missingCost || issues.missingUnit || issues.missingVendor);
  // Matches the Cleanup tab badge (lib/cleanup/cleanup-badge.ts).
  const reviewIds = new Set(review.map(({ item }) => item.id));
  const badge = items.filter((item) => item._count.recipeItems > 0 && (reviewIds.has(item.id) || priceFreshness(item.priceUpdatedAt, item.unitCost, now).unpriced)).length;

  const sections = [
    { id: "allergens", label: "Allergens & diet", count: review.length + glutenCheck.length },
    { id: "prices", label: "Prices", count: missingPrice.length + stalePrice.length + integrity.length },
    { id: "duplicates", label: "Duplicates", count: duplicates.length + categoryGroups.length },
    { id: "units", label: "Units", count: units.length },
    { id: "recipes", label: "Recipes & names", count: otherCategories.length + noMethod.length + clipped.length + noisyNames.length },
    { id: "unused", label: "Unused", count: unused.length },
  ];

  return <div className="space-y-6">
    <PageHeader title="Cleanup" subtitle={`Everything that makes food cost, allergen lines, pull lists or recipe cards wrong. Most-used first. ${badge ? `${badge} ingredient${badge === 1 ? "" : "s"} used in recipes ${badge === 1 ? "needs" : "need"} a label check or a price.` : "Every ingredient used in a recipe has a current label check and a price."}`} />

    {query.merged && <p role="status" className="rounded-lg border border-sage-soft bg-pale-sage p-3 text-sm">Ingredient replacement completed. Recipe quantities and prep notes were retained; any matching lines were combined using compatible units.</p>}
    {query.moved && <p role="status" className="rounded-lg border border-sage-soft bg-pale-sage p-3 text-sm">
      Moved {query.moved} ingredient{query.moved === "1" ? "" : "s"} from “{query.from}” to “{query.to}”.
    </p>}

    <nav aria-label="Cleanup sections" className="no-print sticky top-[var(--top-bar)] z-20 -mx-4 overflow-x-auto border-b border-line bg-surface px-4 md:-mx-7 md:px-7">
      <ul className="flex gap-1 py-2">
        {sections.map((section) => <li key={section.id}>
          <a href={`#${section.id}`} className="flex items-center gap-2 whitespace-nowrap rounded-full border border-hairline bg-canvas px-3 py-1.5 text-sm hover:border-ink">
            {section.label}
            <span className={`tabular-nums text-xs font-semibold ${section.count ? "text-paprika" : "text-sage"}`}>{section.count || "✓"}</span>
          </a>
        </li>)}
      </ul>
    </nav>

    {/* Allergens & diet */}
    <section id="allergens" className="scroll-mt-28 space-y-4">
      <SectionTitle title="Allergens & diet" note="Never reviewed, or last checked over 6 months ago." />
      <Card>
        <CardHeader><h3>Label review <span className="text-sm font-normal text-zinc-500">· {review.length} due · {untagged} with no diet</span></h3></CardHeader>
        <div className="p-4 sm:p-5">
          <p className="mb-3 text-sm text-zinc-600">{canEdit ? "Tick ingredients to work on several at once. Setting a diet or allergens saves the tags only. Mark a label checked after you've read it." : "Ingredient labels that need checking."}</p>
          {!review.length ? <Done>Every ingredient has been reviewed in the last 6 months.</Done>
            : canEdit ? <LabelReview limit={LIST_LIMIT} showAll={showAll} rows={review.map(({ item, status }) => ({ ...labelTags(item), name: item.name, category: item.category, detail: `${usedIn(item._count.recipeItems)}, ${status.label.toLowerCase()}`, dismissed: dismissedAllergens(item, item.allergenDismissals) }))} />
            : <><ul className="divide-y divide-hairline">
              {limit(review).map(({ item, status }) => <li key={item.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <Link href={`/items/${item.id}`} className="font-medium text-ink underline-offset-2 hover:underline">{item.name}</Link>
                  <span className="block text-xs text-zinc-500">{item.category} · {usedIn(item._count.recipeItems)} · {status.label}</span>
                  <span className="block text-xs text-zinc-600">Allergens: {allergenLabels(parseAllergens(item.allergens)) || "none tagged"}</span>
                </div>
                <Badge color="amber">{parseDiet(item.diet) ?? "diet not tagged"}</Badge>
              </li>)}
            </ul>
            <ShowAll shown={limit(review).length} total={review.length} anchor="allergens" /></>}
        </div>
      </Card>
      <Card>
        <CardHeader><h3>Possible gluten, not tagged ({glutenCheck.length})</h3></CardHeader>
        <div className="p-4 text-sm sm:p-5">
          <p className="mb-2 text-zinc-600">Names that suggest barley, rye, malt or beer. A hint only: check each label before tagging.</p>
          {glutenCheck.length ? <ItemLinks items={glutenCheck.map((item) => ({ id: item.id, name: item.name, meta: item.category }))} /> : <Done>Nothing flagged.</Done>}
        </div>
      </Card>
    </section>

    {/* Prices */}
    <section id="prices" className="scroll-mt-28 space-y-4">
      <SectionTitle title="Prices" note="Ingredients used in at least one recipe. A missing price makes food cost read low." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><h3>No price ({missingPrice.length})</h3></CardHeader>
          <div className="p-4 text-sm sm:p-5">
            {missingPrice.length ? <PriceList rows={limit(missingPrice).map(({ item }) => ({ id: item.id, name: item.name, uses: item._count.recipeItems, detail: `per ${item.unit}` }))} /> : <Done>Every used ingredient has a price.</Done>}
            <ShowAll shown={limit(missingPrice).length} total={missingPrice.length} anchor="prices" />
          </div>
        </Card>
        <Card>
          <CardHeader><h3>Price over {PRICE_STALE_DAYS} days old ({stalePrice.length})</h3></CardHeader>
          <div className="p-4 text-sm sm:p-5">
            {stalePrice.length ? <PriceList rows={limit(stalePrice).map(({ item, price }) => ({ id: item.id, name: item.name, uses: item._count.recipeItems, detail: `${money(item.unitCost, 2)}/${item.unit} · ${price.label}` }))} /> : <Done>No stale prices.</Done>}
            <ShowAll shown={limit(stalePrice).length} total={stalePrice.length} anchor="prices" />
          </div>
        </Card>
      </div>
      <Card id="integrity" className="scroll-mt-28">
        <CardHeader><h3>Missing a price, unit or vendor ({integrity.length})</h3></CardHeader>
        <p className="px-4 pt-3 text-sm text-zinc-600 sm:px-5">Ingredients used in recipes, custom menus or festival counts. This is the number on Today&apos;s integrity card.</p>
        <div className="p-4 text-sm sm:p-5">
          {integrity.length ? <PriceList rows={limit(integrity).map(({ item, issues }) => ({ id: item.id, name: item.name, uses: item._count.recipeItems,
            detail: [issues.missingCost && "Missing cost", issues.missingUnit && "Missing unit", issues.missingVendor && "No vendor"].filter(Boolean).join(" · ") }))} />
            : <Done>All in-use ingredients have a price, unit and vendor.</Done>}
          <ShowAll shown={limit(integrity).length} total={integrity.length} anchor="integrity" />
        </div>
      </Card>
    </section>

    {/* Duplicates */}
    <section id="duplicates" className="scroll-mt-28 space-y-4">
      <SectionTitle title="Duplicates" note="Two records for one thing split the pull list and the order." />
      <Card>
        <CardHeader><h3>Categories that look the same ({categoryGroups.length})</h3></CardHeader>
        <div className="space-y-3 p-4 text-sm sm:p-5">
          {!categoryGroups.length ? <Done>No look-alike categories.</Done> : categoryGroups.map((group) => <div key={group.join("|")} className="rounded-lg border border-hairline p-3">
            <p className="font-medium">{group.map((name) => `${name} (${categoryCounts.get(name)})`).join(" · ")}</p>
            {canEdit && <div className="mt-2 flex flex-wrap gap-2">
              {group.flatMap((from) => group.filter((to) => to !== from).map((to) => <form key={`${from}>${to}`} action={moveIngredientCategory}>
                <input type="hidden" name="from" value={from} />
                <input type="hidden" name="to" value={to} />
                <button className="rounded-full border border-hairline px-3 py-1 text-xs hover:border-ink">Move {categoryCounts.get(from)} from “{from}” into “{to}”</button>
              </form>))}
            </div>}
          </div>)}
          <p className="text-xs text-zinc-500">Also worth a look: ingredients filed in the wrong category (e.g. Water under Frozen). Change those on the ingredient page.</p>
        </div>
      </Card>
      <Card>
        <CardHeader><h3>Possible duplicate ingredients ({duplicates.length})</h3></CardHeader>
        <div className="space-y-4 p-4 text-sm sm:p-5">
          <p className="text-zinc-600">Same words in a different order or plural. Compare product, vendor, codes and measurement basis before treating two records as the same ingredient.</p>
          {!duplicates.length && <Done>No look-alike names.</Done>}
          {duplicates.map((group) => <div key={group[0].id} className="overflow-x-auto rounded-lg border border-hairline">
            <table className="w-full text-left text-sm"><thead className="bg-stone text-xs text-zinc-500"><tr>{["Ingredient", "Vendor / codes", "Cost basis", "Recipes", "Other uses", ...(canEdit ? ["Merge"] : [])].map((label) => <th key={label} className="px-3 py-2 font-medium">{label}</th>)}</tr></thead>
              <tbody>{group.map((item) => <tr key={item.id} className="border-t border-hairline align-top">
                <td className="px-3 py-2"><Link href={`/items/${item.id}`} className="font-medium underline-offset-2 hover:underline">{item.name}</Link></td>
                <td className="px-3 py-2">{item.vendor?.name ?? "—"}<span className="block font-mono text-xs text-zinc-500">{item.sku ?? "—"} · {item.gcode ?? "—"}</span></td>
                <td className="px-3 py-2 tabular-nums">{money(item.unitCost, 5)} / {item.unit}</td>
                <td className="px-3 py-2 tabular-nums">{item._count.recipeItems}</td>
                <td className="px-3 py-2 tabular-nums">{usage(item) - item._count.recipeItems}</td>
                {canEdit && <td className="space-y-1 px-3 py-2">{group.filter((target) => target.id !== item.id).map((target) => <Link key={target.id} href={`/items/merge?source=${item.id}&target=${target.id}`} className="block text-gold underline">Keep {target.name} →</Link>)}</td>}
              </tr>)}</tbody></table>
          </div>)}
        </div>
      </Card>
      {canEdit && <Card id="compare" className="scroll-mt-28">
        <CardHeader><h3>Compare any two ingredients</h3></CardHeader>
        <div className="p-4 text-sm sm:p-5">
          <p className="mb-3 text-zinc-600">For names that differ more (e.g. “Black Pepper” vs “Black Pepper, Coarse Grind”).</p>
          <IngredientMergePicker sourceId={query.source} items={items.map((item) => ({ id: item.id, name: item.name, meta: `${item._count.recipeItems} recipes · ${item.vendor?.name ?? "No vendor"} · ${money(item.unitCost, 5)}/${item.unit}` }))} />
        </div>
      </Card>}
    </section>

    {/* Units */}
    <section id="units" className="scroll-mt-28 space-y-4">
      <SectionTitle title="Units" note="Recipe amounts that can't be turned into how the ingredient is bought." />
      <Card>
        <CardHeader><h3>Can&apos;t convert ({units.length})</h3></CardHeader>
        <div className="p-4 text-sm sm:p-5">
          <p className="mb-3 text-zinc-600">These lines add no cost and print as split amounts on pull lists (“1.28 qt + 1.14 lb”). Fix by recording a weight per cup or per each on the ingredient (Measurements), or change the recipe line&apos;s unit.</p>
          {!units.length ? <Done>Every recipe line converts.</Done> : <ul className="divide-y divide-hairline">
            {limit(units).map((problem) => <li key={problem.itemId} className="py-2">
              <Link href={`/items/${problem.itemId}`} className="font-medium underline-offset-2 hover:underline">{problem.itemName}</Link>
              <span className="text-zinc-600"> · bought by <b>{problem.purchaseUnit}</b>, recipes use <b>{problem.units.join(", ")}</b></span>
              <span className="block text-xs text-zinc-500">
                {problem.recipes.slice(0, 6).map((recipe, i) => <span key={recipe.id}>{i > 0 && ", "}<Link href={`/recipes/${recipe.id}${canEdit ? "?edit=1" : ""}`} className="underline">{recipe.name}</Link></span>)}
                {problem.recipes.length > 6 && ` and ${problem.recipes.length - 6} more`}
              </span>
            </li>)}
          </ul>}
          <ShowAll shown={limit(units).length} total={units.length} anchor="units" />
        </div>
      </Card>
    </section>

    {/* Recipes & names */}
    <section id="recipes" className="scroll-mt-28 space-y-4">
      <SectionTitle title="Recipes & names" note="Things that print wrong on recipe cards and order lists." />
      <Card id="recipe-categories" className="scroll-mt-28">
        <CardHeader><h3>Merge recipe categories ({otherCategories.length})</h3></CardHeader>
        <div className="p-4 text-sm sm:p-5">
          <p className="mb-2 text-zinc-600">Recipe categories that aren&apos;t on the approved list. {canEdit ? "Pick where each one belongs. Nothing moves until you confirm." : "A manager can move them."}</p>
          {otherCategories.length ? <RecipeCategories groups={otherCategories} canEdit={canEdit} /> : <Done>Every recipe uses an approved category.</Done>}
        </div>
      </Card>
      <Card>
        <CardHeader><h3>Steps that may be missing a first letter ({clipped.length} recipes)</h3></CardHeader>
        <div className="p-4 text-sm sm:p-5">
          <p className="mb-2 text-zinc-600">Steps that start with a lowercase letter, like “lace brisket”. Open the recipe and fix the step if it&apos;s cut off.</p>
          {clipped.length ? <ul className="space-y-2">{clipped.map(({ recipe, steps }) => <li key={recipe.id}>
            <Link href={`/recipes/${recipe.id}${canEdit ? "?edit=1" : ""}`} className="font-medium underline">{recipe.name}</Link>
            <ul className="mt-0.5 space-y-0.5 text-xs text-zinc-600">{steps.slice(0, 4).map((step) => <li key={step.n}>Step {step.n}: “{step.text.slice(0, 70)}{step.text.length > 70 ? "…" : ""}”</li>)}</ul>
          </li>)}</ul> : <Done>Nothing flagged.</Done>}
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><h3>Recipes with no method ({noMethod.length})</h3></CardHeader>
          <div className="p-4 text-sm sm:p-5">
            {noMethod.length ? <ul className="grid gap-1 sm:grid-cols-2">{noMethod.map((recipe) => <li key={recipe.id}><Link href={`/recipes/${recipe.id}${canEdit ? "?edit=1" : ""}`} className="underline">{recipe.name}</Link></li>)}</ul> : <Done>Every recipe has a method.</Done>}
          </div>
        </Card>
        <Card>
          <CardHeader><h3>Ingredient names with notes in them ({noisyNames.length})</h3></CardHeader>
          <div className="p-4 text-sm sm:p-5">
            <p className="mb-2 text-zinc-600">Brackets, question marks or “please…” typed into the name print on order lists.</p>
            {noisyNames.length ? <ItemLinks items={noisyNames.map((item) => ({ id: item.id, name: item.name, meta: item.category }))} /> : <Done>Names are clean.</Done>}
          </div>
        </Card>
      </div>
    </section>

    {/* Unused */}
    <section id="unused" className="scroll-mt-28 space-y-4">
      <SectionTitle title="Unused" note="No recipe, custom menu, purchase count, festival count or invoice uses these (old Inventory and Order Guide records also count). Safe candidates to delete." />
      <Card><div className="p-4 text-sm sm:p-5">
        {unused.length ? <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{limit(unused).map((item) => <li key={item.id}><Link href={`/items/${item.id}`} className="underline-offset-2 hover:underline">{item.name}</Link></li>)}</ul> : <Done>Every ingredient is in use.</Done>}
        <ShowAll shown={limit(unused).length} total={unused.length} anchor="unused" />
      </div></Card>
      {isAdmin && (oldRecords!.total > 0 || query.oldRecords) && <Card id="old-records" className="scroll-mt-28">
        <CardHeader><h3>Old Inventory and Order Guide records ({oldRecords!.total})</h3></CardHeader>
        <div className="space-y-3 p-4 text-sm sm:p-5">
          {query.oldRecords === "cleared" && <p role="status" className="rounded-lg border border-sage-soft bg-pale-sage p-3">Cleared {query.count ?? "the"} old records. Those ingredients can now be deleted or merged.</p>}
          {query.oldRecords === "changed" && <p role="alert" className="rounded-lg border border-safety-200 bg-safety-50 p-3 text-safety-700">The old records changed after this page loaded, so nothing was cleared. Download the CSV again, then clear.</p>}
          {oldRecords!.total > 0 ? <>
            <p className="text-zinc-600">Left over from the retired Inventory and Order Guide pages: {oldRecords!.inventory} inventory counts, {oldRecords!.guides} order guides with {oldRecords!.lines} lines. They block deleting or merging the ingredients they name. Download them first, then clear. Festival and menu-rollout order guides are separate and are not touched.</p>
            <OldRecordsClear action={clearOldInventoryRecords} inventory={oldRecords!.inventory} guides={oldRecords!.guides} lines={oldRecords!.lines} />
          </> : <Done>No old records left.</Done>}
        </div>
      </Card>}
    </section>
  </div>;
}

function usedIn(n: number) {
  return `used in ${n} recipe${n === 1 ? "" : "s"}`;
}

function SectionTitle({ title, note }: { title: string; note: string }) {
  return <div><h2 className="font-display text-2xl text-ink">{title}</h2><p className="text-sm text-zinc-600">{note}</p></div>;
}

function Done({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-sage">✓ {children}</p>;
}

function ShowAll({ shown, total, anchor }: { shown: number; total: number; anchor: string }) {
  return total > shown ? <Link href={`/cleanup?all=1#${anchor}`} className="mt-3 inline-block text-sm text-gold underline">Show all {total}</Link> : null;
}

function ItemLinks({ items }: { items: { id: string; name: string; meta: string }[] }) {
  return <ul className="list-disc space-y-1 pl-5">{items.map((item) => <li key={item.id}><Link href={`/items/${item.id}`} className="underline">{item.name}</Link> <span className="text-xs text-zinc-500">· {item.meta}</span></li>)}</ul>;
}

function PriceList({ rows }: { rows: { id: string; name: string; uses: number; detail: string }[] }) {
  return <ul className="divide-y divide-hairline">{rows.map((row) => <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
    <Link href={`/items/${row.id}`} className="min-w-0 truncate underline-offset-2 hover:underline">{row.name}</Link>
    <span className="min-w-0 text-xs tabular-nums text-zinc-500">{row.detail} · {usedIn(row.uses)}</span>
  </li>)}</ul>;
}
