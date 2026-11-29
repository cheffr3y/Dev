import type { SpecialDraft } from "./special-costing";

// Roadmap 4.5: turn a saved special into real recipes. It only ever creates new recipes (the special
// itself and each temporary sub-recipe it uses); catalog recipes it uses stay as they are and are linked.
// Never overwrite a live recipe: a name already in the catalog stops the promotion.

export type PromotionCatalog = {
  items: { id: string; name: string }[];
  recipes: { id: string; name: string }[];
};
export type PromotedRecipe = {
  tempId: string; name: string; yieldQty: number; yieldUnit: string; menuPrice: number | null;
  items: { itemId: string; quantity: number; unit: string }[];
  // A component points at a catalog recipe ("recipe") or another recipe created in this promotion ("new").
  components: { child: { kind: "recipe" | "new"; id: string }; quantity: number; unit: string }[];
};
export type PromotionPlan = { ok: true; recipes: PromotedRecipe[] } | { ok: false; problems: string[] };

const key = (name: string) => name.trim().toLowerCase();

export function planSpecialPromotion(draft: SpecialDraft, catalog: PromotionCatalog): PromotionPlan {
  const problems: string[] = [];
  const temps = new Map(draft.nodes.map(node => [node.id, node]));
  const items = new Map(catalog.items.map(item => [item.id, item]));
  const recipes = new Set(catalog.recipes.map(recipe => recipe.id));
  const root = draft.nodes[0];
  if (!root) return { ok: false, problems: ["The special has no recipe to promote."] };

  // Children first, so every new recipe exists before a parent links to it. Cycles stop the promotion.
  const order: string[] = [], state = new Map<string, "visiting" | "done">();
  const visit = (id: string) => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "visiting") { problems.push("A sub-recipe refers back to itself. Remove the circular link first."); return; }
    state.set(id, "visiting");
    for (const line of temps.get(id)!.lines) if (line.kind === "recipe" && temps.has(line.sourceId)) visit(line.sourceId);
    state.set(id, "done"); order.push(id);
  };
  visit(root.id);

  const planned: PromotedRecipe[] = order.map(id => {
    const node = temps.get(id)!;
    if (!node.lines.length) problems.push(`${node.name} has no ingredients or sub-recipes yet.`);
    const itemLines = new Map<string, { itemId: string; quantity: number; unit: string }>();
    const childLines = new Map<string, PromotedRecipe["components"][number]>();
    for (const line of node.lines) {
      if (line.kind === "ingredient") {
        const item = items.get(line.sourceId);
        if (!item) { problems.push(`${node.name}: an ingredient is no longer in the catalog. Replace it first.`); continue; }
        const same = itemLines.get(item.id);
        if (same && same.unit !== line.unit) { problems.push(`${node.name}: ${item.name} is listed twice in different units (${same.unit} and ${line.unit}). Combine them first.`); continue; }
        itemLines.set(item.id, { itemId: item.id, quantity: (same?.quantity ?? 0) + line.quantity, unit: line.unit });
      } else {
        const child = temps.has(line.sourceId) ? { kind: "new" as const, id: line.sourceId } : recipes.has(line.sourceId) ? { kind: "recipe" as const, id: line.sourceId } : null;
        if (!child) { problems.push(`${node.name}: a recipe it uses is no longer in the catalog. Replace it first.`); continue; }
        const same = childLines.get(line.sourceId);
        if (same && same.unit !== line.unit) { problems.push(`${node.name}: the same sub-recipe is listed twice in different units (${same.unit} and ${line.unit}). Combine them first.`); continue; }
        childLines.set(line.sourceId, { child, quantity: (same?.quantity ?? 0) + line.quantity, unit: line.unit });
      }
    }
    return { tempId: node.id, name: node.name.trim(), yieldQty: node.yieldQty, yieldUnit: node.yieldUnit,
      menuPrice: node.id === root.id && draft.menuPrice > 0 ? draft.menuPrice : null, items: [...itemLines.values()], components: [...childLines.values()] };
  });

  const taken = new Set(catalog.recipes.map(recipe => key(recipe.name))), names = new Set<string>();
  for (const recipe of planned) {
    if (taken.has(key(recipe.name))) problems.push(`A recipe named "${recipe.name}" already exists. Rename it in the special so the existing recipe isn't touched.`);
    else if (names.has(key(recipe.name))) problems.push(`Two recipes would both be named "${recipe.name}". Give each a different name.`);
    names.add(key(recipe.name));
  }
  return problems.length ? { ok: false, problems: [...new Set(problems)] } : { ok: true, recipes: planned };
}
