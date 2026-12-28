import { parseAllergens } from "./allergens";
import { tagSources, type ByproductUse } from "./byproducts";

// Allergens an ingredient's name and category point to. Every one is a question for a person: nothing
// here tags an ingredient, and a suggestion is still made on one whose label was already checked.

export type AllergenHint = { key: string; because: string };

const set = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

export const MILK_WORDS = set(`milk cream creme butter buttermilk halfandhalf sweetcreambutter cheese cheddar mozzarella parmesan parmigiano reggiano provolone swiss gruyere gouda feta ricotta
  mascarpone brie camembert asiago romano pecorino manchego havarti muenster colby monterey queso cotija burrata neufchatel yogurt yoghurt kefir whey ghee ranch alfredo custard casein caseinate`);
// "Milks", "butters" and "cheeses" that aren't dairy, and dairy-free versions.
export const NOT_MILK = set(`plant vegan oat almond soy coconut rice cashew hemp pea macadamia hazelnut flax nut peanut cocoa margarine substitute alternative imitation analog non free tartar
  egg tofu violife daiya miyoko oatly silk shea pickle`);

const EGG = set("egg yolk mayonnaise mayo aioli meringue hollandaise bearnaise custard brioche challah eggnog");
const FISH = set(`fish anchovy salmon cod haddock pollock tuna trout walleye perch tilapia halibut mahi catfish bass snapper sole flounder swordfish sardine herring smelt whitefish lox caviar roe
  worcestershire bluegill grouper monkfish branzino mackerel eel caesar surimi bonito dashi`);
const SHELLFISH = set("shrimp prawn crab lobster crawfish crayfish langoustine krill shellfish clam mussel oyster scallop squid calamari octopus surimi");
const NUTS = set("almond walnut pecan cashew pistachio hazelnut macadamia praline marzipan nutella frangipane pesto gianduja");
const PEANUT = set("peanut");
const SOY = set("soy soya soybean tofu tempeh miso edamame tamari shoyu teriyaki hoisin ponzu");
const SESAME = set("sesame tahini hummus benne halva furikake gomasio");
const BREADS = set(`bread baguette bun brioche challah ciabatta focaccia sourdough croissant pita naan bagel crouton breadcrumb panko breading breaded pretzel biscuit waffle pancake cake cupcake cookie brownie
  doughnut donut pastry phyllo filo muffin scone pie pizza dough roux stuffing hoagie croutons crostini texas batter`);
const PASTAS = set("pasta macaroni spaghetti lasagna ravioli tortellini orzo couscous noodle ramen udon fettuccine linguine penne rigatoni cavatappi farfalle rotini gemelli semolina gnocchi");
const WHEATS = set("wheat flour farro bulgur spelt durum seitan kamut graham cracker hoisin teriyaki shoyu");
const NOT_WHEAT = set("rice corn almond coconut chickpea tapioca potato cassava masa oat buckwheat quinoa bean lentil glass cornstarch");
const BEERS = set("beer lager ale stout ipa porter malt malted barley rye pilsner");

const wordsOf = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/half\s*(?:-|&|and|n|\s)+\s*half/g, "halfandhalf").split(/[^a-z0-9]+/).filter(Boolean);
const find = (words: string[], list: Set<string>) => words.find((word) =>
  [word, word.replace(/s$/, ""), word.replace(/es$/, ""), word.replace(/ies$/, "y"), word.replace(/ves$/, "f")].some((form) => list.has(form)));

/** The nine major allergens, plus gluten from beer, barley and rye. In the app's usual allergen order. */
export function suggestAllergens({ name, category }: { name: string; category: string }): AllergenHint[] {
  if (/\b(paper|disposable|cleaning|chemical|equipment|smallware|packaging)s?\b/i.test(category)) return [];
  const words = wordsOf(name), text = words.join(" "), produce = /\b(produce|fruit|vegetable)s?\b/i.test(category);
  const free = (...names: string[]) => names.some((word) => new RegExp(`\\b(${word}s? free|(no|non|without) ${word}s?)\\b`).test(text));
  const plant = /\b(vegan|plant based|imitation egg)\b/.test(text);
  const hints: AllergenHint[] = [];
  const add = (key: string, because: string | undefined | false) => { if (because) hints.push({ key, because }); };

  add("milk", !produce && !plant && !free("dairy", "milk") && !find(words, NOT_MILK) && find(words, MILK_WORDS));
  add("milk", !hints.length && !produce && !plant && !free("dairy", "milk") && find(words, set("pesto caesar brioche")));
  add("milk", !hints.length && /\bcheese/i.test(category) && !plant && !free("dairy") && !find(words, NOT_MILK) && "category");
  add("eggs", !plant && !free("egg") && !/\begg (substitute|replacer)/.test(text) && !/\bcaesar\b.*\bromaine\b/.test(text) && find(words, EGG) || (!plant && /\bcaesar dressing\b/.test(text) && "caesar dressing"));
  add("fish", !plant && !free("fish") && !(find(words, set("caesar")) && !/dressing/.test(text)) && !/\bswedish fish\b/.test(text) && find(words, FISH));
  add("shellfish", !plant && !free("shellfish") && !produce && !/\boyster (mushroom|cracker)/.test(text) && !/\bmushrooms?\b.*\boyster/.test(text) && find(words, SHELLFISH));
  add("tree_nuts", !free("nut") && (find(words, NUTS) || (/\b(pine|brazil|tree|mixed) nuts?\b/.test(text) && "nut")));
  add("peanuts", !free("peanut", "nut") && find(words, PEANUT));
  const noWheat = free("gluten", "wheat") || /\bgf\b/.test(text);
  const sauce = /\bsauce\b/.test(text) || /\bpickles?\b/.test(text), squash = /\bsquash\b/.test(text);
  const roll = /\b(bread|bakery|baked)/i.test(category) || /\b(dinner|kaiser|slider|hoagie|egg|parker house) rolls?\b/.test(text);
  const wheat = !noWheat && !produce && (find(words, WHEATS) || (!sauce && !squash && find(words, new Set([...BREADS, ...PASTAS]))) || (roll && find(words, set("roll wrap wrapper"))) || (/\bwontons?\b/.test(text) && "wonton") || (/\bsoy sauce\b/.test(text) && "soy sauce"));
  const bakery = !noWheat && !wheat && /\b(bread|bakery|baked)/i.test(category) && "category";
  // "Rice flour" and "corn bread mix" name the grain that isn't wheat; "wheat" itself always counts.
  add("wheat", words.includes("wheat") && !words.includes("buckwheat") ? !noWheat && "wheat" : !find(words, NOT_WHEAT) && (wheat || bakery));
  add("soy", !free("soy") && find(words, SOY));
  add("sesame", !free("sesame") && (find(words, SESAME) || (/\beverything (bagel|seasoning|spice)/.test(text) && "everything bagel")));
  add("gluten", !noWheat && !hints.some((hint) => hint.key === "wheat") && !/\b(ginger|root|birch) (beer|ale)\b|\b(whiskey|whisky|bourbon)\b/.test(text) && find(words, BEERS));
  return hints;
}

export type DismissalScope = { itemName: string; vendorId: string | null; sku: string | null };
type Named = { name: string; vendorId?: string | null; sku?: string | null };
const blank = (value: string | null | undefined) => value?.trim() || null;

/** A dismissal holds only while the ingredient's name, vendor and item number are the ones it was made for. */
export const dismissalHolds = (item: Named, row: DismissalScope) =>
  item.name === row.itemName && blank(item.vendorId) === blank(row.vendorId) && blank(item.sku) === blank(row.sku);
export const dismissedAllergens = (item: Named, rows: (DismissalScope & { allergen: string })[] | undefined) =>
  [...new Set((rows ?? []).filter((row) => dismissalHolds(item, row)).map((row) => row.allergen))];

export type HintedItem = Named & { id: string; category: string; allergens: string | null; allergenDismissals?: (DismissalScope & { allergen: string })[] };

/** What this ingredient's name suggests that nobody has tagged or waved off. */
export function untaggedHints(item: HintedItem): AllergenHint[] {
  const settled = new Set([...parseAllergens(item.allergens), ...dismissedAllergens(item, item.allergenDismissals)]);
  return suggestAllergens(item).filter((hint) => !settled.has(hint.key));
}

/** The columns untaggedHints needs, for any query that loads ingredients. */
export const hintSelect = {
  id: true, name: true, category: true, allergens: true, vendorId: true, sku: true,
  allergenDismissals: { select: { allergen: true, itemName: true, vendorId: true, sku: true } },
} as const;

export type HintNode = { name?: string; items: { item: HintedItem }[]; components: { childId: string }[]; byproductUses: ByproductUse[] | undefined };
export type LikelyMissing = AllergenHint & { itemId: string; itemName: string; via: string | null };

/** Untagged hints anywhere in a recipe: its ingredients, its sub-recipes', and any by-product maker's. */
export function likelyMissing(rootId: string, byId: Map<string, HintNode>): LikelyMissing[] {
  const found = new Map<string, LikelyMissing>(), seen = new Set<string>(), queue = [rootId];
  while (queue.length) {
    const id = queue.shift()!, node = byId.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    for (const { item } of node.items) for (const hint of untaggedHints(item)) {
      const key = `${item.id}:${hint.key}`;
      if (!found.has(key)) found.set(key, { ...hint, itemId: item.id, itemName: item.name, via: id === rootId ? null : node.name ?? null });
    }
    queue.push(...tagSources(node));
  }
  return [...found.values()];
}
