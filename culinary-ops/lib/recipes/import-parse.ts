import { allergensIn } from "./import-allergens";
import { RECIPE_CATEGORIES } from "../ingredients/categories";

// Reads a recipe pasted from ChatGPT (roadmap 4.11). Plain text rules, no AI and no network.
// Built around Jeff's layout: title, a "Field / Specification" table, a "Qty / Ingredient / Prep"
// table, "Action — detail" steps, then labelled lines (Storage & hold — …, Allergens — …). It also
// accepts the same thing as markdown (ChatGPT's Copy button), bulleted ingredients and numbered steps.
// Nothing is dropped silently: whatever has no home in a recipe comes back in `leftovers`.

export type Measure = { quantity: number; unit: string };
export type ParsedLine = { raw: string; name: string; measures: Measure[]; note: string; group: string };
export type ParsedRecipe = {
  name: string; category: string; station: string;
  /** False when the category is only a guess from the name. An update keeps the recipe's own category then. */
  categoryStated: boolean;
  yieldQty: number | null; yieldUnit: string; yieldText: string;
  prepMinutes: number | null; cookMinutes: number | null;
  shelfLife: string; storage: string; criticalNotes: string;
  allergens: string[]; allergenText: string;
  ingredients: ParsedLine[]; steps: string[]; leftovers: string[];
};

// --- Numbers and units ------------------------------------------------------

const FRACTIONS: Record<string, number> = { "¼": 1 / 4, "½": 1 / 2, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8, "⅕": 1 / 5, "⅙": 1 / 6 };
const GLYPHS = Object.keys(FRACTIONS).join("");
const NUMBER = String.raw`(?:\d+[\s-]+\d+\/\d+|\d+\/\d+|\d+\s*[${GLYPHS}]|[${GLYPHS}]|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)`;

function toNumber(text: string): number {
  const value = text.trim().replace(/,/g, "");
  const glyph = value.match(new RegExp(`^(\\d*)\\s*([${GLYPHS}])$`));
  if (glyph) return Number(glyph[1] || 0) + FRACTIONS[glyph[2]];
  const mixed = value.match(/^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  return Number(value);
}

// Spelling → the unit the app stores. Kitchen counts the app has no unit for (clove, sprig…)
// keep their own word, so the review asks instead of guessing a weight.
const UNIT_WORDS: Record<string, string> = Object.fromEntries(Object.entries({
  tsp: "tsp tsps teaspoon teaspoons", tbsp: "tbsp tbsps tbs tablespoon tablespoons",
  "fl oz": "floz fl.oz fluidounce fluidounces", cup: "cup cups c", pint: "pint pints pt pts", quart: "quart quarts qt qts",
  gallon: "gallon gallons gal gals", ml: "ml milliliter milliliters", liter: "liter liters litre litres l",
  oz: "oz ounce ounces", lb: "lb lbs pound pounds #", gram: "g gr gram grams", kg: "kg kilo kilos kilogram kilograms",
  each: "each ea pc pcs piece pieces", dozen: "dozen doz dz", case: "case cases cs", can: "can cans", bottle: "bottle bottles", bunch: "bunch bunches",
  clove: "clove cloves", sprig: "sprig sprigs", head: "head heads", stalk: "stalk stalks", slice: "slice slices", sheet: "sheet sheets",
  leaf: "leaf leaves", stick: "stick sticks", bag: "bag bags", jar: "jar jars", package: "package packages pkg", pinch: "pinch pinches", dash: "dash dashes",
}).flatMap(([unit, words]) => words.split(" ").map(word => [word, unit])));

type Read = Measure & { length: number; upTo: number | null; bare: boolean };

/** A quantity at the start of the text: "8.00 fl oz", "1½ lb", "3–4 cloves", "2" (each). */
function readMeasure(text: string): Read | null {
  const number = text.match(new RegExp(`^\\s*(?:about|approx\\.?|approximately|~|≈)?\\s*(${NUMBER})(?:\\s*(?:-|–|—|to)\\s*(${NUMBER}))?`, "i"));
  if (!number) return null;
  const quantity = toNumber(number[1]), upTo = number[2] ? toNumber(number[2]) : null;
  if (!Number.isFinite(quantity)) return null;
  const rest = text.slice(number[0].length);
  const fluid = rest.match(/^[\s-]*(?:fl\.?|fluid)\s*(?:oz\.?|ounces?)(?![a-z])/i);
  const word = fluid ?? rest.match(/^[\s-]*(#|[a-z]+)\.?(?![a-z])/i);
  // Case matters only here: T is a tablespoon, t is a teaspoon.
  const unit = fluid ? "fl oz" : word?.[1] === "T" ? "tbsp" : word?.[1] === "t" ? "tsp" : word ? UNIT_WORDS[word[1].toLowerCase()] : undefined;
  return { ...kitchenUnit(quantity, unit ?? "each"), length: number[0].length + (unit ? word![0].length : 0), upTo, bare: !unit };
}

// Named measures with one accepted size.
function kitchenUnit(quantity: number, unit: string): Measure {
  if (unit === "pinch") return { quantity: tidy(quantity / 16), unit: "tsp" };
  if (unit === "dash") return { quantity: tidy(quantity / 8), unit: "tsp" };
  return { quantity: tidy(quantity), unit };
}
export const tidy = (value: number) => Number(value.toFixed(6));

/** Every way a quantity is written, best first: "2 cups (240 g)", "1 lb / 454 g", "2 lb 4 oz". */
function readMeasures(text: string): { measures: Measure[]; rest: string; range: string } {
  const measures: Measure[] = [], first = readMeasure(text);
  if (!first) return { measures, rest: text.trim(), range: "" };
  let rest = text.slice(first.length), current: Measure = { quantity: first.quantity, unit: first.unit };
  const range = first.upTo != null ? `up to ${tidy(first.upTo)} ${first.unit}` : "";
  // "2 (14 oz) cans tomatoes": two cans, or 28 oz.
  if (first.bare) {
    const pack = rest.match(/^\s*\(?([^()]*?)\)?\s+(cans?|jars?|bags?|packages?|bottles?)\b/i), size = pack && readMeasure(pack[1]);
    if (pack && size && !size.bare) {
      measures.push({ quantity: current.quantity, unit: UNIT_WORDS[pack[2].toLowerCase()] }, { quantity: tidy(current.quantity * size.quantity), unit: size.unit });
      return { measures, rest: rest.slice(pack[0].length).trim(), range };
    }
  }
  const compound = rest.match(/^\s*(?:\+|plus|and)?\s*(?=[\d.¼-⅞])/i), extra = compound && !first.bare ? readMeasure(rest.slice(compound[0].length)) : null;
  const factor = extra && !extra.bare ? SAME_FAMILY[`${extra.unit}>${current.unit}`] : undefined;
  if (compound && extra && factor) {
    current = { quantity: tidy(current.quantity + extra.quantity * factor), unit: current.unit };
    rest = rest.slice(compound[0].length + extra.length);
  }
  measures.push(current);
  for (let more = true; more;) {
    more = false;
    const slash = rest.match(/^\s*(?:\/|\||=|or)\s*/i), alternate = slash && readMeasure(rest.slice(slash[0].length));
    if (slash && alternate && !alternate.bare) { measures.push({ quantity: alternate.quantity, unit: alternate.unit }); rest = rest.slice(slash[0].length + alternate.length); more = true; continue; }
    const paren = rest.match(/^\s*\(([^()]*)\)/), inside = paren && readMeasure(paren[1]);
    if (paren && inside && !inside.bare && !paren[1].slice(inside.length).trim()) { measures.push({ quantity: inside.quantity, unit: inside.unit }); rest = rest.slice(paren[0].length); more = true; }
  }
  return { measures, rest: rest.trim(), range };
}
const SAME_FAMILY: Record<string, number> = { "oz>lb": 1 / 16, "tbsp>cup": 1 / 16, "tsp>tbsp": 1 / 3, "tsp>cup": 1 / 48, "fl oz>cup": 1 / 8, "cup>quart": 1 / 4, "fl oz>quart": 1 / 32, "quart>gallon": 1 / 4, "gram>kg": 1 / 1000, "ml>liter": 1 / 1000 };

// --- Lines ------------------------------------------------------------------

type Line = { text: string; heading: boolean; level: number; list: "" | "number" | "bullet"; label: string; cells: string[] | null };

// The name of Jeff's ChatGPT project; copying a whole chat puts it in front of each of his messages.
const CHAT_HEADER = /^\s*(?:Mise\s*[—–-]\s*Culinary Ops\s*)+/;

const plain = (text: string) => text.replace(/(\*\*|__|`)/g, "").replace(/(^|\s)[*_](?=\S)/g, "$1").replace(/(\S)[*_](?=\s|$|[.,;:])/g, "$1").replace(/\s+/g, " ").trim();

function readLine(source: string): Line | null {
  if (CHAT_HEADER.test(source)) return null;
  // ChatGPT's source links are citations, not recipe text. Other links keep their words.
  const text = source.replace(/\s*\(?\[[^\]]*\]\([^)]*utm_source=chatgpt[^)]*\)\)?/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[\u00a0\u202f]/g, " ").replace(/[\u200b-\u200d\ufe0f\u{1F000}-\u{1FAFF}\u2600-\u27BF]/gu, "").replace(/^\s*>\s?/, "").trimEnd();
  if (!text.trim() || /^\s*(?:[-*_=]\s*){3,}$/.test(text) || /^\s*```/.test(text)) return null;
  if (/^\s*\|.*\|\s*$/.test(text) || text.includes("\t")) {
    const cells = (text.includes("\t") ? text.split("\t") : text.trim().slice(1, -1).split("|")).map(plain);
    if (cells.every(cell => /^:?-+:?$/.test(cell))) return null; // markdown's |---|---| rule
    return { text: cells.filter(Boolean).join(" "), heading: false, level: 0, list: "", label: "", cells };
  }
  const bullet = text.match(/^\s*(?:([-*•·▪◦☐])|(\d+)[.)])\s+/), body = bullet ? text.slice(bullet[0].length) : text;
  const hashes = body.match(/^\s*#{1,6}\s+/), bold = body.match(/^\s*\*\*([^*]+)\*\*\s*:?\s*$/);
  const inner = hashes ? body.slice(hashes[0].length).replace(/^\d+[.)]\s+/, "") : body;
  const label = inner.match(/^\s*\*\*([^*]+?)[:.]?\*\*\s*(?::|[—–-](?=\s))?\s*(?=\S)/);
  return { text: plain(inner), heading: !!hashes || (!!bold && !bullet), level: hashes ? hashes[0].trim().length : 0, list: bullet ? (bullet[2] ? "number" : "bullet") : "", label: label && !bold ? plain(label[1]).replace(/[:.]$/, "") : "", cells: null };
}

type Section = "ingredients" | "method" | "storage" | "shelfLife" | "critical" | "allergens" | "other";
const bare = (text: string) => text.replace(/\s*:$/, "").trim();

/** Labels that are never a cooking step. "Hold sauce" and "Store shrimp" are steps, so match narrowly. */
function labelSection(label: string): Section | null {
  const text = bare(label).toLowerCase();
  if (/^allergens?\b/.test(text)) return "allergens";
  if (/^storage\b|^hold(?:ing)?(?: life)?$|^hold(?:ing)? (?:&|and) storage$/.test(text)) return "storage";
  if (/^shelf[\s-]?life\b/.test(text)) return "shelfLife";
  if (/^critical\b|^haccp\b|^food safety\b|^ccps?\b/.test(text)) return "critical";
  if (/\bcosts?$|^cost\b|^costing\b|^scaling (?:check|notes?)$|^(?:chef(?:['’]?s)? |kitchen )?notes?$|^tips?$|^variations?$|^substitutions?$|^equipment$|^make[\s-]ahead$|^ivario program\b|^verification\b/.test(text)) return "other";
  return null;
}
function headingSection(line: Line): { section: Section; group: string } | null {
  if (line.cells || line.list) return null;
  const text = bare(line.text), parts = text.match(/^(.*?)\s*[—–:(-]\s*(.*?)\)?$/);
  for (const [section, words] of [["ingredients", /^(?:ingredients?|ingredient list)$/i], ["method", /^(?:method|instructions|directions|procedure|steps|preparation)$/i]] as const) {
    if (words.test(text)) return { section, group: "" };
    if (parts && words.test(parts[1]) && parts[2].length <= 40) return { section, group: groupName(parts[2]) };
  }
  const named = text.match(/^(.{1,40}?)\s+ingredients$/i);
  if (named && (line.heading || /^[A-Z]/.test(text))) return { section: "ingredients", group: groupName(named[1]) };
  const labelled = splitLabel(line) ? null : labelSection(text);
  return labelled && (line.heading || text.split(/[^\p{L}]+/u).filter(Boolean).length <= 3) ? { section: labelled, group: "" } : null;
}
const groupName = (text: string) => bare(text).replace(/^for (?:the )?/i, "").replace(/^\w/, letter => letter.toUpperCase()).slice(0, 100);

/** "Label — detail" or "Label: detail", for short labels only. */
function splitLabel(line: Line): { label: string; detail: string } | null {
  if (line.cells) return null;
  if (line.label) {
    const detail = line.text.slice(line.label.length).replace(/^\s*[:.—–-]+\s*/, "").trim();
    if (detail) return { label: line.label, detail };
  }
  const match = line.text.match(/^([^—–:]{2,60}?)(?:\s+[—–]\s+|:\s+)(.+)$/);
  if (!match || match[1].split(/\s+/).length > 8 || /[.!?,;]$/.test(match[1])) return null;
  return { label: match[1].trim(), detail: match[2].trim() };
}

// --- Tables -----------------------------------------------------------------

type Columns = { name: number; amounts: number[]; unit: number; notes: number[] };
function ingredientColumns(cells: string[] | null): Columns | null {
  if (!cells) return null;
  const find = (pattern: RegExp) => cells.flatMap((cell, index) => pattern.test(cell) ? [index] : []);
  const [name = -1] = find(/^(?:ingredients?|items?|product)$/i), amounts = find(/^(?:qty|quantity|amount|measure|weight|volume|us|metric|grams?)\b/i);
  return name >= 0 && amounts.length ? { name, amounts, unit: find(/^(?:unit|uom)s?$/i)[0] ?? -1, notes: find(/^(?:prep|preparation|notes?|spec|specification|form)\b/i) } : null;
}
const isSpecHeader = (line: Line) => !!line.cells && /^(?:field|spec)$/i.test(line.cells[0] ?? "") && /^(?:specification|details?|value|spec)$/i.test(line.cells[1] ?? "");

function ingredientFromRow(cells: string[], columns: Columns, group: string): ParsedLine | null {
  const name = cells[columns.name] ?? "", unit = columns.unit >= 0 ? cells[columns.unit] ?? "" : "";
  if (!name) return null;
  const measures: Measure[] = [], notes = columns.notes.map(index => cells[index] ?? "").filter(Boolean);
  for (const index of columns.amounts) {
    const cell = cells[index] ?? "", read = readMeasures(/^[\d\s./,¼-⅞–-]+$/.test(cell) && unit ? `${cell} ${unit}` : cell);
    measures.push(...read.measures);
    for (const extra of [read.range, read.rest]) if (extra && !/^[—–-]+$/.test(extra)) notes.push(extra);
  }
  return { raw: cells.filter(Boolean).join(" · "), name, measures, note: notes.join(", "), group };
}

export function parseIngredientText(source: string, group = ""): ParsedLine {
  const raw = plain(source.replace(/^\s*(?:[-*•·▪◦☐]|\d+[.)])\s+/, ""));
  const lead = raw.replace(/^an?\s+(?=(?:pinch|dash|bunch|can|bottle|dozen)\b)/i, "1 ");
  let { measures, rest, range } = readMeasures(lead);
  if (!measures.length) {
    // "Kosher salt — 20 g, plus more" / "Butter: 1 lb"
    const trailing = lead.match(/^(.+?)\s*(?:[—–:]|\s-)\s*(.+)$/), read = trailing && readMeasures(trailing[2]);
    if (trailing && read?.measures.length) { measures = read.measures; range = read.range; rest = `${trailing[1]}${read.rest ? `, ${read.rest.replace(/^,\s*/, "")}` : ""}`; }
  }
  rest = rest.replace(/^of\s+/i, "");
  const notes = range ? [range] : [];
  let name = rest.replace(/\s*\(([^()]*)\)/g, (_, inside: string) => { notes.unshift(inside.trim()); return ""; });
  const cut = name.match(/^(.*?)(?:,\s+|\s+[—–]\s+)(.*)$/);
  if (cut?.[1]) { name = cut[1]; notes.unshift(cut[2]); }
  const vague = name.match(/^(.*?)\s+((?:to taste|as needed|for (?:garnish|serving)).*)$/i);
  if (vague) { name = vague[1]; notes.unshift(vague[2]); }
  return { raw, name: name.trim(), measures, note: notes.filter(Boolean).join(", "), group };
}

// --- Yield, time, category ----------------------------------------------------

export function parseYield(text: string): { quantity: number | null; unit: string } {
  const serves = text.match(/^\s*(?:serves|feeds)\s+(.*)$/i);
  const value = (serves?.[1] ?? text).replace(/^\s*(?:makes|yields?)\s+/i, "").split(/\s*[·•;(]|\s+\/\s+/)[0];
  const read = readMeasure(value);
  if (!read) return { quantity: null, unit: "servings" };
  const words = value.slice(read.length).trim().split(/\s+(?:at|with|of|@)\s+|,/)[0].trim();
  if (!read.bare) return { quantity: read.quantity, unit: read.unit };
  // A plated dish is costed per serving, the app's own word for it.
  const unit = !words || serves || /^(?:entr[ée]es?|plates?|portions?|servings?|guests?|people|orders?)\b/i.test(words) ? "servings" : words.toLowerCase().slice(0, 40);
  return { quantity: read.quantity, unit };
}

/** Minutes in "1 hour 30 min" or "8–12 min" (the longer end, so nobody is short on time). */
export function parseMinutes(text: string): number | null {
  let total = 0, found = false;
  for (const match of text.matchAll(new RegExp(`(${NUMBER})(?:\\s*(?:-|–|—|to)\\s*(${NUMBER}))?\\s*(hours?|hrs?|h|minutes?|mins?|m|days?)\\b`, "gi"))) {
    const value = toNumber(match[2] ?? match[1]), unit = match[3].toLowerCase();
    total += value * (unit.startsWith("h") ? 60 : unit.startsWith("d") ? 1440 : 1); found = true;
  }
  return found ? Math.round(total) : null;
}
const COOKING = /\b(?:cook|bake|roast|fry|grill|smoke|simmer|braise|boil|steam|sear)/i;

const CATEGORY_WORDS: Array<[RegExp, string]> = [
  [/vinaigrette|dressing/i, "Dressing/Vinaigrette"], [/brine|marinade/i, "Marinade/Brine"], [/\b(?:stock|broth|fumet|dashi)\b/i, "Stock/Broth"],
  [/soup|chowder|bisque|\bchili\b/i, "Soup"], [/\brub\b|seasoning|spice blend/i, "Seasoning/Rub"], [/pickle|kraut|kimchi|ferment/i, "Pickle/Ferment"],
  [/\bdough\b|\bbatter\b/i, "Dough/Batter"], [/salad|slaw/i, "Salad"], [/cake|torte|\bpie\b|tart|cookie|brownie|pudding|cr[èe]me br[ûu]l[ée]e|panna cotta|ice cream|sorbet/i, "Dessert"],
  [/\bsauce\b|gravy|aioli|beurre|\bjus\b|remoulade|hollandaise|\bmayo\b|chimichurri|pesto|coulis|glaze/i, "Sauce"], [/bread|\bbuns?\b|\brolls?\b|biscuit|focaccia/i, "Bread/Baked"],
];
const knownCategory = (text: string) => RECIPE_CATEGORIES.find(category => category.localeCompare(text.trim(), "en", { sensitivity: "base" }) === 0) ?? "";
function guessCategory(name: string, yieldText: string): string {
  // Only the dish itself: "Shrimp with Lemon Beurre Blanc" is not a sauce.
  const dish = name.split(/\s+(?:with|over|in|and|&)\s+|\s+[—–]\s+/i)[0];
  if (/entr[ée]e|\bplates?\b/i.test(yieldText)) return "Entrée";
  return CATEGORY_WORDS.find(([pattern]) => pattern.test(dish))?.[1] ?? "Other";
}

// --- The recipe ---------------------------------------------------------------

/** Every recipe in the paste, in order. A copied chat often holds several versions. */
export function parseRecipes(text: string): ParsedRecipe[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map(readLine).filter((line): line is Line => line != null);
  // Each recipe is anchored on its ingredient list; a second list with no new title is another part of the same recipe.
  const starts: { at: number; title: string }[] = [];
  let floor = 0;
  for (let index = 0; index < lines.length; index++) {
    const heading = headingSection(lines[index]);
    const opens = heading?.section === "ingredients" || (!!ingredientColumns(lines[index].cells) && headingSection(lines[index - 1] ?? lines[index])?.section !== "ingredients");
    if (!opens) continue;
    const title = findTitle(lines, floor, index);
    const sameRecipe = starts.length > 0 && (heading?.group || !title) && !lines.slice(floor, index).some(line => isSpecHeader(line) || headingSection(line)?.section === "method");
    if (!sameRecipe) starts.push({ at: title?.at ?? index, title: title?.text ?? "" });
    floor = index + 1;
  }
  return starts.map((start, index) => parseOne(lines.slice(start.at, starts[index + 1]?.at), start.title)).filter(recipe => recipe.ingredients.length > 0);
}

function findTitle(lines: Line[], from: number, before: number): { at: number; text: string } | null {
  let anchor = before;
  for (let index = from; index < before; index++) if (isSpecHeader(lines[index]) || specKind(splitLabel(lines[index])?.label ?? "")) { anchor = index; break; }
  const candidates: { at: number; text: string; heading: boolean; capitals: number }[] = [];
  for (let index = anchor - 1; index >= from && index >= anchor - 6; index--) {
    const line = lines[index], text = line.text.replace(/^(?:recipe(?: name)?|title|dish)\s*:\s*/i, "");
    if (line.cells || line.list || headingSection(line) || text.length > 100 || /[.!?:,;]$/.test(text)) continue;
    const words = text.split(/\s+/).filter(word => /^[\p{L}]{4,}/u.test(word));
    candidates.push({ at: index, text, heading: line.heading, capitals: words.length ? words.filter(word => /^\p{Lu}/u.test(word)).length / words.length : 0 });
  }
  const best = candidates.find(line => line.heading) ?? candidates.find(line => line.capitals >= 0.6) ?? candidates[0];
  if (!best) return null;
  // "Beurre Blanc — 1 Qt": the batch size lives in the yield, and recipes scale.
  const size = best.text.match(/^(.+?)\s+[—–-]\s+([^—–]+)$|^(.+?)\s+\(([^()]+)\)$/), tail = size && (size[2] ?? size[4]);
  const read = tail ? readMeasure(tail) : null;
  return { at: best.at, text: size && tail && read && (!read.bare || /^\s*(?:servings?|portions?)/i.test(tail.slice(read.length))) ? (size[1] ?? size[3]) : best.text };
}

function specKind(label: string): "yield" | "yieldQty" | "yieldUnit" | "timing" | "prep" | "cook" | "station" | "category" | null {
  const text = bare(label).toLowerCase();
  if (/^(?:yield|yields|serves|makes|servings|portions|batch size)$/.test(text)) return "yield";
  if (/^(?:yield|batch) (?:quantity|qty|amount)$/.test(text)) return "yieldQty";
  if (/^yield unit$/.test(text)) return "yieldUnit";
  if (/^(?:timing|times?)$/.test(text)) return "timing";
  if (/^(?:prep|active)(?: time)?$/.test(text)) return "prep";
  if (/^(?:cook|bake|cooking|baking)(?: time)?$/.test(text)) return "cook";
  if (/\bstation$/.test(text)) return "station"; // "Venue / Station" and "Category / Station" too
  if (/^(?:category|course)$/.test(text)) return "category";
  return null;
}

function parseOne(lines: Line[], title: string): ParsedRecipe {
  const recipe: ParsedRecipe = { name: title, category: "", categoryStated: false, station: "", yieldQty: null, yieldUnit: "servings", yieldText: "", prepMinutes: null, cookMinutes: null,
    shelfLife: "", storage: "", criticalNotes: "", allergens: [], allergenText: "", ingredients: [], steps: [], leftovers: [] };
  const method: Array<{ heading: string } | { label: string; detail: string; text: string; list: Line["list"] }> = [];
  const add = (current: string, text: string) => current ? `${current}\n${text}` : text;
  const file = (section: Section, text: string, label = "") => {
    if (section === "storage") recipe.storage = add(recipe.storage, /\blife$/i.test(label) ? `${label}: ${text}` : text);
    else if (section === "shelfLife") recipe.shelfLife = recipe.shelfLife ? `${recipe.shelfLife}, ${text}` : text;
    else if (section === "critical") recipe.criticalNotes = add(recipe.criticalNotes, text);
    else if (section === "allergens") recipe.allergenText = add(recipe.allergenText, text);
    else recipe.leftovers.push(label ? `${label} — ${text}` : text);
  };
  const yields = { yieldQty: "", yieldUnit: "" };
  const spec = (label: string, value: string) => {
    const kind = specKind(label);
    if (kind === "yield") { const { quantity, unit } = parseYield(/^serves$/i.test(bare(label)) ? `serves ${value}` : value); Object.assign(recipe, { yieldQty: quantity, yieldUnit: unit, yieldText: value }); }
    else if (kind === "yieldQty" || kind === "yieldUnit") { // two rows in the house format: "2" and "qt"
      yields[kind] = value; recipe.yieldText = [yields.yieldQty, yields.yieldUnit].filter(Boolean).join(" ");
      const { quantity, unit } = parseYield(recipe.yieldText); Object.assign(recipe, { yieldQty: quantity, yieldUnit: unit });
    }
    else if (kind === "timing") for (const part of value.split(/\s*[/·•;,|]\s*/)) {
      const minutes = parseMinutes(part); if (minutes == null || /\btotal\b/i.test(part)) continue;
      if (/\bprep|\bactive/i.test(part)) recipe.prepMinutes = (recipe.prepMinutes ?? 0) + minutes;
      else if (COOKING.test(part)) recipe.cookMinutes = (recipe.cookMinutes ?? 0) + minutes;
    }
    else if (kind === "prep") recipe.prepMinutes = parseMinutes(value);
    else if (kind === "cook") recipe.cookMinutes = parseMinutes(value);
    else if (kind === "station") {
      const parts = value.split(/\s+[/·]\s+/);
      if (/category/i.test(label)) recipe.category = knownCategory(parts[0]);
      recipe.station = (/venue|category/i.test(label) ? parts.length > 1 || /venue/i.test(label) ? parts.at(-1)! : "" : value).slice(0, 100);
    }
    else if (kind === "category") recipe.category = knownCategory(value);
    else file(labelSection(label) ?? "other", value, bare(label));
  };

  let section: "head" | Section = "head", group = "", columns: Columns | null = null, titled = false, methodLevel = 0;
  for (const line of lines) {
    if (!titled && title && !line.cells && line.text.replace(/^(?:recipe(?: name)?|title|dish)\s*:\s*/i, "").startsWith(title)) { titled = true; continue; }
    if (isSpecHeader(line)) { section = "head"; continue; }
    const header = ingredientColumns(line.cells);
    if (header) { columns = header; if (section !== "ingredients") { section = "ingredients"; group = ""; } continue; }
    const heading = headingSection(line);
    if (heading) { section = heading.section; if (section === "ingredients" || section === "method") { group = heading.group; columns = null; } if (section === "method") { methodLevel = line.level; if (group) method.push({ heading: group }); } continue; }
    // "## Plate Build" after "## Method" is its own section, not a step.
    if (section === "method" && line.level > 0 && line.level <= methodLevel) { section = "other"; recipe.leftovers.push(line.text); continue; }
    const labelled = splitLabel(line), known = labelled && labelSection(labelled.label);
    if (labelled && known && section !== "ingredients") { file(known, labelled.detail, labelled.label); continue; }

    if (section === "head") {
      if (line.cells && line.cells.length > 1) spec(line.cells[0], line.cells.slice(1).filter(Boolean).join(" · "));
      else if (labelled && specKind(labelled.label)) for (const part of line.text.split(/\s*[|•]\s*/)) { const piece = part.match(/^([^:—–]+?)\s*(?::|[—–])\s*(.+)$/); if (piece) spec(piece[1], piece[2]); }
      else recipe.leftovers.push(line.text);
    } else if (section === "ingredients") {
      if (labelled && known) { section = "other"; file(known, labelled.detail, labelled.label); continue; }
      const filled = line.cells?.filter(Boolean) ?? [];
      if (line.cells && filled.length > 1) {
        const parsed = columns ? ingredientFromRow(line.cells, columns, group) : ingredientFromRow(line.cells, looseColumns(line.cells), group);
        if (parsed) recipe.ingredients.push(parsed); else recipe.leftovers.push(line.text);
        continue;
      }
      const quantity = readMeasure(line.text);
      if (line.heading || filled.length === 1 || (!line.list && !quantity && /:$/.test(line.text))) { group = groupName(line.text); continue; }
      // After a table, a bare sentence is commentary, and it ends the ingredient list.
      if (!line.list && (columns || /[.!?]$/.test(line.text)) && !quantity) { recipe.leftovers.push(line.text); if (columns) section = "other"; continue; }
      recipe.ingredients.push(parseIngredientText(line.text, group));
    } else if (section === "method") {
      if (line.heading || (!line.list && /:$/.test(line.text) && line.text.length <= 60)) method.push({ heading: bare(line.text).replace(/^\d+[.)]\s+/, "") });
      else {
        // "Whisk: …" style labels need a capital after the colon, so "Bake: 400°F" still reads as one.
        const step = labelled && (line.label || line.text.slice(labelled.label.length).trimStart().match(/^[—–]/) || /^[\p{Lu}\d]/u.test(labelled.detail)) ? labelled : null;
        method.push({ label: step?.label ?? "", detail: step?.detail ?? line.text, text: line.text, list: line.list });
      }
    } else file(section, line.text);
  }

  // Once the steps clearly use labels, a bare paragraph among them is chat, not a step.
  const styled = method.filter(entry => "label" in entry && entry.label).length >= 2;
  let pending = "", open = -1;
  for (const entry of method) {
    if ("heading" in entry) { pending = entry.heading; open = -1; continue; }
    if (styled && !entry.label && !entry.list) { recipe.leftovers.push(entry.text); continue; }
    const step = entry.label ? `${entry.label} — ${entry.detail}` : entry.detail;
    if (pending) { recipe.steps.push(entry.label ? `${pending}: ${step}` : `${pending} — ${step}`); open = entry.label || entry.list !== "bullet" ? -1 : recipe.steps.length - 1; pending = ""; }
    else if (open >= 0 && entry.list === "bullet" && !entry.label) recipe.steps[open] = `${recipe.steps[open].replace(/([^.!?])$/, "$1.")} ${step}`;
    else { open = -1; recipe.steps.push(step); }
  }
  recipe.allergens = allergensIn(recipe.allergenText);
  recipe.categoryStated = recipe.category !== "";
  recipe.category ||= guessCategory(recipe.name, recipe.yieldText);
  return recipe;
}

// A table with no header row: amounts are the cells that read fully as a measure, the name is the first that doesn't.
function looseColumns(cells: string[]): Columns {
  const amounts = cells.flatMap((cell, index) => { const read = readMeasures(cell); return read.measures.length && !read.rest ? [index] : []; });
  const words = cells.flatMap((cell, index) => cell && !amounts.includes(index) ? [index] : []);
  return { name: words[0] ?? -1, amounts, unit: -1, notes: words.slice(1) };
}
