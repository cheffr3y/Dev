import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CostIntegrityBanner } from "../../components/CostAudit";
import { dishGapNames, isIngredientInUse } from "./ingredient-scope";

const now = new Date("2026-12-01T12:00:00Z");
const item = (id: string, name: string, unitCost = 0, allergenReviewedAt: Date | null = null) => ({ id, name, unitCost, priceUpdatedAt: now, allergenReviewedAt });
const recipe = (id: string, items: ReturnType<typeof item>[], children: string[] = []) => ({ id, items: items.map(item => ({ item })), byproductUses: undefined, components: children.map(childId => ({ childId })) });

test("gaps count ingredient records, so two with the same name are two", () => {
  const recipes = [recipe("soup", [item("butter-1", "Butter")]), recipe("dish", [item("butter-2", "Butter")], ["soup"])];
  assert.deepEqual(dishGapNames(recipes, [{ recipeId: "dish" }], now).unpriced, ["Butter", "Butter"]);
});

test("a purchased ingredient served as it is counts, once, even when a recipe also uses it", () => {
  const bun = item("bun", "Bun");
  const recipes = [recipe("burger", [bun, item("beef", "Beef", 5, now)]), recipe("other", [item("salt", "Salt")])];
  const gaps = dishGapNames(recipes, [{ recipeId: "burger" }, { recipeId: null, item: bun }, { recipeId: null, item: item("chips", "Chips", 2) }], now);
  assert.deepEqual(gaps.unpriced, ["Bun"]);
  assert.deepEqual(gaps.unreviewed, ["Bun", "Chips"], "a recipe that isn't on the list (Salt) stays out");
  assert.deepEqual(dishGapNames(recipes, [], now), { unpriced: [], stale: [], unreviewed: [], reviewStale: [] });
});

test("in use means a recipe, custom menu or festival count; past invoices don't count", () => {
  const count = { recipeItems: 0, festivalOnHand: 0, customMenuItems: 0, purchaseLines: 4 };
  assert.equal(isIngredientInUse(count), false);
  assert.equal(isIngredientInUse({ ...count, customMenuItems: 1 }), true);
});

test("the banner names its scope and reads right for one and many", () => {
  const text = (props: Partial<Parameters<typeof CostIntegrityBanner>[0]>) => renderToStaticMarkup(<CostIntegrityBanner scope="on this menu" unpriced={[]} stale={[]} {...props} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const one = text({ unpriced: ["Bun"], stale: ["Beef"], unreviewed: ["Bun"] });
  for (const words of ["1 missing price ", "1 ingredient on this menu has no price", "1 price at least 90 days old", "1 ingredient on this menu needs its allergens"]) assert.ok(one.includes(words), words);
  const many = text({ scope: "in recipes", unpriced: ["Butter", "Butter"], stale: ["Beef", "Pork"], unreviewed: ["Butter", "Butter"] });
  for (const words of ["2 missing prices", "2 ingredients in recipes have no price", "Butter (2 records)", "2 prices at least 90 days old", "2 ingredients in recipes need their allergens"]) assert.ok(many.includes(words), words);
});
