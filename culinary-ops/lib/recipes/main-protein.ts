import type { ByproductUse } from "./byproducts";

// "Smoked brisket plate" with no brisket anywhere in it is probably missing a line. This asks about it;
// it never decides. Only finished dishes are checked: a brisket rub or a wing sauce has no brisket.

const PREP = new Set(["sauce", "dressing/vinaigrette", "marinade/brine", "stock/broth", "seasoning/rub", "garnish", "pickle/ferment", "dough/batter", "bread/baked", "prep/build", "beverage", "dessert", "other", "side"]);
const PREP_NAME = /\b(batter|rub|sauces?|brine|marinade|glaze|jam|aioli|gravy|stock|broth|dressing|vinaigrette|seasoning|spice|breading|dredge|dip|butter|mustard|relish|slaw|crust|filling|mix|jus|demi|cure|bun|buns)\s*$/i;
const NOT_MEAT = /\b(vegan|vegetarian|veggie|meatless|plant[\s-]based|impossible|beyond|tofu|seitan|tempeh|jackfruit|mock|imitation|cauliflower|mushroom|black bean)\b/i;

const FISH = "fish|salmon|cod|haddock|pollock|tuna|trout|walleye|perch|tilapia|halibut|mahi|catfish|bass|snapper|sole|flounder|swordfish|whitefish|bluegill|grouper|sardine|anchov";
const POULTRY = "chicken|wing|drumm?ette|thigh";
const BEEF = "beef|chuck|brisket|sirloin|ribeye|rib eye|tenderloin|striploin|steak|short rib|patty|patties|hanger|flank|skirt|round|oxtail";
const PORK = "pork|butt|shoulder|belly|bacon|ham|loin|rib|carnitas|prosciutto|pancetta|guanciale";
// What the name says, and the ingredient words that satisfy it. The most specific come first.
const PROTEINS: [word: string, match: RegExp, found: string][] = [
  ["short rib", /\bshort[\s-]?ribs?\b/i, "short rib"],
  ["brisket", /\bbrisket\b/i, "brisket"],
  ["wings", /\bwings?\b/i, POULTRY],
  ["ribeye", /\brib[\s-]?eye\b/i, "rib ?eye|steak"],
  ["ribs", /\bribs?\b/i, "rib"],
  ["burger", /\b(cheese|ham|smash ?)?burgers?\b/i, `${BEEF}|burger|bison|turkey|lamb`],
  ["steak", /\bsteaks?\b(?!\s+(fries|sauce|seasoning))/i, BEEF],
  ["pastrami", /\bpastrami\b/i, "pastrami|brisket"],
  ["bacon", /\bbacon\b|\bblt\b/i, "bacon|belly"],
  ["sausage", /\bsausages?\b/i, "sausage|brat|kielbasa|chorizo|andouille|pork"],
  ["brat", /\bbrat(s|wurst)?\b/i, "brat|sausage|pork"],
  ["chorizo", /\bchorizo\b/i, "chorizo|pork"],
  ["ham", /\bham\b/i, "ham"],
  ["chicken", /\bchicken\b(?!\s+fried)/i, POULTRY],
  ["turkey", /\bturkey\b/i, "turkey"],
  ["duck", /\bduck\b/i, "duck"],
  ["quail", /\bquail\b(?!\s+eggs?)/i, "quail"],
  ["pork", /\bpork\b|\bcarnitas\b|\bporchetta\b/i, PORK],
  ["beef", /\bbeef\b/i, BEEF],
  ["lamb", /\blamb\b/i, "lamb"],
  ["veal", /\bveal\b/i, "veal"],
  ["bison", /\bbison\b/i, "bison"],
  ["venison", /\bvenison\b/i, "venison"],
  ["shrimp", /\b(shrimp|prawns?)\b/i, "shrimp|prawn"],
  ["crab", /\bcrab\b/i, "crab"],
  ["lobster", /\blobster\b/i, "lobster"],
  ["scallops", /\bscallops?\b/i, "scallop"],
  ["mussels", /\bmussels?\b/i, "mussel"],
  ["clams", /\bclams?\b/i, "clam"],
  ["oysters", /\boysters?\b(?!\s+(mushroom|cracker))/i, "oyster"],
  ["calamari", /\b(calamari|squid)\b/i, "calamari|squid"],
  ...["salmon", "cod", "haddock", "tuna", "trout", "walleye", "perch", "halibut", "tilapia", "catfish"].map((fish): [string, RegExp, string] => [fish, new RegExp(`\\b${fish}\\b`, "i"), fish]),
  ["fish", /\bfish\b/i, FISH],
];
// "Duck fat fries" and "chicken gravy" name a flavor, not a portion of meat.
const FLAVOR = /\b(chicken|beef|pork|duck|turkey|ham|bacon|lamb|veal|fish|shrimp|crab|lobster)[\s-]+(fat|stock|broth|gravy|jus|skin|bone|salt|rub|style|spice)\b/gi;

export type ProteinNode = { name: string; category: string; items: { item: { name: string } }[]; components: { childId: string }[]; byproductUses: ByproductUse[] | undefined };

/** The protein a finished dish is named for, when nothing in it or its sub-recipes is that protein. */
export function missingProtein(id: string, byId: Map<string, ProteinNode>): string | null {
  const dish = byId.get(id);
  if (!dish || PREP.has(dish.category.trim().toLowerCase()) || PREP_NAME.test(dish.name) || NOT_MEAT.test(dish.name)) return null;
  const name = dish.name.replace(FLAVOR, " ");
  const named = PROTEINS.filter(([, match]) => match.test(name));
  if (!named.length) return null;
  const ingredients: string[] = [], seen = new Set<string>(), queue = [id];
  while (queue.length) {
    const next = queue.pop()!, node = byId.get(next);
    if (!node || seen.has(next)) continue;
    seen.add(next);
    ingredients.push(...node.items.map(({ item }) => item.name.replace(FLAVOR, " ")));
    queue.push(...node.components.map((line) => line.childId));
  }
  // An empty recipe already says "no ingredients".
  if (!ingredients.length) return null;
  const missing = named.find(([, , found]) => !ingredients.some((ingredient) => new RegExp(`\\b(${found})`, "i").test(ingredient)));
  return missing?.[0] ?? null;
}

export const proteinPrompt = (word: string) => `No ${word} found. Check the recipe.`;
export const MAIN_PROTEIN = "main-protein";
/** Holds while the recipe keeps the name it had. */
export const proteinDismissed = (name: string, rows: { check: string; recipeName: string }[] | undefined) => (rows ?? []).some((row) => row.check === MAIN_PROTEIN && row.recipeName === name);
