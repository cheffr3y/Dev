import { recipePurchaseQuantity, convertIngredientQty } from "../ingredients/measurements";
import {
  buildCostMap, buildCostStatus, componentBatchFactor, componentLineCost, costPerYieldUnit,
  costUnitLabel, foodCostPct, lineCost, type RecipeCostNode, type RecipeItemWithCost,
} from "./costing";

export type CostSheetRecipe = Omit<RecipeCostNode, "items" | "components"> & {
  menuPrice?: number | null;
  items: (RecipeItemWithCost & { id: string; item: { name: string } })[];
  components: (RecipeCostNode["components"][number] & { id: string; child: { name: string } })[];
};

export function recipeCostSheet(recipe: CostSheetRecipe, recipes: RecipeCostNode[], scale: number) {
  const catalog = new Map(recipes.map((node) => [node.id, node]));
  catalog.set(recipe.id, recipe);
  const costMap = buildCostMap([...catalog.values()]);
  const ingredients = recipe.items.map((line) => {
    const { cost, converted } = lineCost(line);
    return {
      id: line.id, name: line.item.name, quantity: line.quantity * scale, unit: line.unit,
      unitCost: line.item.unitCost, costUnit: costUnitLabel(line.item.unit),
      yieldPercent: line.item.measurementReviewedAt ? (line.item.yieldFactor ?? 1) * 100 : null,
      // Entered but not applied yet: said on the sheet, never costed.
      waitingYieldPercent: !line.item.measurementReviewedAt && (line.item.yieldFactor ?? 1) !== 1 ? (line.item.yieldFactor ?? 1) * 100 : null,
      edibleUnitCost: line.item.measurementReviewedAt && line.item.usableCosting ? (() => { const quantity = recipePurchaseQuantity(1, line.item.unit, line.item); return quantity == null ? null : quantity * line.item.unitCost; })() : null,
      yieldApplied: !!line.item.measurementReviewedAt && !!line.item.usableCosting && recipePurchaseQuantity(line.quantity,line.unit,line.item) !== convertIngredientQty(line.quantity,line.unit,line.item.unit,line.item),
      cost: cost * scale, converted, purchasedQuantity: line.item.measurementReviewedAt ? recipePurchaseQuantity(line.quantity*scale,line.unit,line.item) : null, purchasedUnit:line.item.unit,
    };
  });
  const components = recipe.components.map((line) => {
    const child = catalog.get(line.childId);
    return {
      id: line.id, name: line.child.name, quantity: line.quantity * scale, unit: line.unit,
      unitCost: child ? costPerYieldUnit(costMap.get(child.id) ?? 0, child.yieldQty) : null,
      costUnit: child ? costUnitLabel(child.yieldUnit) : "unit",
      yieldPercent: null, waitingYieldPercent: null, edibleUnitCost: null, yieldApplied: false,
      cost: componentLineCost(line, costMap, catalog) * scale, purchasedQuantity:null, purchasedUnit:null,
      converted: child ? componentBatchFactor(line.quantity, line.unit, child.yieldQty, child.yieldUnit).converted : false,
    };
  });
  const ingredientsCost = ingredients.reduce((sum, line) => sum + line.cost, 0);
  const componentsCost = components.reduce((sum, line) => sum + line.cost, 0);
  const totalCost = ingredientsCost + componentsCost;
  const perUnit = costPerYieldUnit(totalCost, recipe.yieldQty * scale);
  // Roadmap 3.1: the shared completeness rule decides "cost" vs. "estimate" on printed cards too.
  const status = buildCostStatus([...catalog.values()]).get(recipe.id) ?? { complete: false, blockers: ["Missing sub-recipe"] };
  const complete = status.complete;
  return {
    complete, blockers: status.blockers,
    ingredients, components, ingredientsCost, componentsCost, totalCost, perUnit,
    costUnit: costUnitLabel(recipe.yieldUnit),
    menuPrice: recipe.menuPrice ?? null,
    foodCostPercent: complete ? foodCostPct(perUnit, recipe.menuPrice) : null,
  };
}

export type RecipeCostSheet = ReturnType<typeof recipeCostSheet>;
