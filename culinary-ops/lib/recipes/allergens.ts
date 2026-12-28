import { tagSources, type ByproductUse } from "./byproducts";

// Allergen catalog + helpers.
//
// Ingredients and manual recipe selections store canonical comma-separated
// keys. A recipe's effective set includes its ingredients and every nested
// sub-recipe, calculated from the supplied live graph or frozen snapshot.

export type AllergenGroup = "major" | "common";

export type Allergen = {
  key: string;
  label: string;
  group: AllergenGroup;
  hint?: string;
};

// FDA "Big 9" major allergens, then a few that come up constantly on the line.
export const ALLERGENS: Allergen[] = [
  { key: "milk", label: "Milk", group: "major" },
  { key: "eggs", label: "Eggs", group: "major" },
  { key: "fish", label: "Fish", group: "major" },
  { key: "shellfish", label: "Shellfish", group: "major", hint: "Crustacean" },
  { key: "tree_nuts", label: "Tree Nuts", group: "major" },
  { key: "peanuts", label: "Peanuts", group: "major" },
  { key: "wheat", label: "Wheat", group: "major" },
  { key: "soy", label: "Soy", group: "major" },
  { key: "sesame", label: "Sesame", group: "major" },
  { key: "gluten", label: "Gluten", group: "common" },
  { key: "allium", label: "Allium", group: "common", hint: "Onion / garlic" },
  { key: "mustard", label: "Mustard", group: "common" },
  { key: "sulfites", label: "Sulfites", group: "common" },
];

export const MAJOR_ALLERGENS = ALLERGENS.filter((a) => a.group === "major");
export const COMMON_ALLERGENS = ALLERGENS.filter((a) => a.group === "common");

const LABELS = new Map(ALLERGENS.map((a) => [a.key, a.label]));
const VALID = new Set(ALLERGENS.map((a) => a.key));

// Map legacy / free-text values onto canonical keys so older comma-separated
// entries (e.g. "dairy, tree nut") keep working after the switch to checkboxes.
const SYNONYMS: Record<string, string> = {
  dairy: "milk",
  cream: "milk",
  butter: "milk",
  cheese: "milk",
  egg: "eggs",
  crustacean: "shellfish",
  crustaceans: "shellfish",
  shrimp: "shellfish",
  prawn: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  "tree nut": "tree_nuts",
  treenut: "tree_nuts",
  treenuts: "tree_nuts",
  nut: "tree_nuts",
  nuts: "tree_nuts",
  almond: "tree_nuts",
  walnut: "tree_nuts",
  pecan: "tree_nuts",
  cashew: "tree_nuts",
  peanut: "peanuts",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  onion: "allium",
  garlic: "allium",
  shallot: "allium",
  leek: "allium",
  "onion/garlic": "allium",
  sulfite: "sulfites",
  sulphite: "sulfites",
  sulphites: "sulfites",
};

function normalizeAllergen(raw: string): string | null {
  const k = raw.trim().toLowerCase();
  if (!k) return null;
  const underscored = k.replace(/[\s-]+/g, "_");
  if (VALID.has(underscored)) return underscored;
  return SYNONYMS[k] ?? SYNONYMS[underscored] ?? null;
}

// Parse a stored allergen string into a de-duplicated list of valid keys in the
// canonical catalog order. Unknown tokens are dropped.
// Wheat always contains gluten, so a wheat tag implies gluten everywhere
// (Jeff, 2026-11-26). The reverse is not true: barley, rye and malt (beer)
// carry gluten without wheat, so Gluten can still be tagged on its own.
// Wheat stays its own tag because it is a Big 9 label allergen and a wheat
// allergy is not the same as celiac disease.
function withImplied(found: Set<string>): Set<string> {
  if (found.has("wheat")) found.add("gluten");
  return found;
}

export function parseAllergens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const found = new Set<string>();
  for (const part of raw.split(",")) {
    const key = normalizeAllergen(part);
    if (key) found.add(key);
  }
  withImplied(found);
  return ALLERGENS.filter((a) => found.has(a.key)).map((a) => a.key);
}

// Serialize selected keys back to storage form (canonical order, valid only).
export function serializeAllergens(keys: Iterable<string>): string {
  const set = withImplied(new Set(keys));
  return ALLERGENS.filter((a) => set.has(a.key))
    .map((a) => a.key)
    .join(",");
}

// Guest-facing "Contains:" wording. Guests ask about gluten, so it leads;
// wheat stays named alongside it: "Gluten (wheat)". Gluten from barley or
// rye alone reads just "Gluten".
export function guestAllergenLabels(keys: string[]): string[] {
  const set = new Set(keys);
  const both = set.has("wheat") && set.has("gluten");
  return ALLERGENS.filter((a) => set.has(a.key) && !(both && a.key === "gluten"))
    .map((a) => (both && a.key === "wheat" ? "Gluten (wheat)" : a.label));
}

export function allergenLabel(key: string): string {
  return LABELS.get(key) ?? key;
}

// Comma-joined human labels, e.g. "Milk, Wheat, Sesame".
export function allergenLabels(keys: string[]): string {
  return keys.map(allergenLabel).join(", ");
}

// Minimal shape needed to walk the sub-recipe tree.
export type AllergenNode = {
  name?: string;
  allergens: string | null;
  items?: Array<{
    name?: string;
    allergens?: string | null;
    item?: { name?: string; allergens?: string | null };
  }>;
  components: { childId: string }[];
  byproductUses: ByproductUse[] | undefined;
};

// Supports both Prisma recipe-item rows and the flat printable recipe tree.
// Missing fields in older snapshots stay missing; never consult live items.
function ingredientSources(node: AllergenNode) {
  return (node.items ?? []).map(line => line.item ?? line);
}

// Effective allergens: manual selections + ingredients + nested sub-recipes.
export function effectiveAllergens(
  rootId: string,
  byId: Map<string, AllergenNode>,
): string[] {
  const acc = new Set<string>();
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = byId.get(id);
    if (!node) return;
    for (const k of parseAllergens(node.allergens)) acc.add(k);
    for (const item of ingredientSources(node)) {
      for (const k of parseAllergens(item.allergens)) acc.add(k);
    }
    for (const source of tagSources(node)) visit(source);
  };
  visit(rootId);
  return ALLERGENS.filter((a) => acc.has(a.key)).map((a) => a.key);
}

// Show the ingredient or direct sub-recipe that contributes an inherited key.
// Manual selections stay independently editable, including overlapping tags.
export function inheritedAllergenSources(
  rootId: string,
  byId: Map<string, AllergenNode>,
): Map<string, string> {
  const sources = new Map<string, string>();
  const root = byId.get(rootId);
  if (!root) return sources;
  const own = new Set(parseAllergens(root.allergens));
  for (const item of ingredientSources(root)) {
    for (const k of parseAllergens(item.allergens)) {
      if (!own.has(k) && !sources.has(k)) sources.set(k, item.name ?? "ingredient");
    }
  }
  const seen = new Set<string>([rootId]);
  const visit = (id: string, viaName: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = byId.get(id);
    if (!node) return;
    for (const k of parseAllergens(node.allergens)) {
      if (!own.has(k) && !sources.has(k)) sources.set(k, viaName);
    }
    for (const item of ingredientSources(node)) {
      for (const k of parseAllergens(item.allergens)) {
        if (!own.has(k) && !sources.has(k)) sources.set(k, viaName);
      }
    }
    for (const source of tagSources(node)) visit(source, viaName);
  };
  for (const c of root.components) {
    const child = byId.get(c.childId);
    visit(c.childId, child?.name ?? "sub-recipe");
  }
  for (const use of root.byproductUses ?? []) visit(use.byproduct.recipeId, use.byproduct.name);
  return sources;
}
