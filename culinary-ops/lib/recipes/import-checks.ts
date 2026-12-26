import { convertIngredientQty } from "../ingredients/measurements";
import { ALLERGENS, parseAllergens } from "./allergens";
import { convertQty, unitFamily, unitLabel } from "./units";
import type { ImportItem, PlannedLine } from "./import-plan";

// "Does this make sense?" checks on a pasted recipe (roadmap 4.11). They only point; the chef decides.

const label = (key: string) => ALLERGENS.find(allergen => allergen.key === key)?.label ?? key;
const list = (values: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(values);

/**
 * Compares the allergens the paste lists with the tags on the matched ingredients. A gap either way
 * usually means a wrong match or an ingredient nobody tagged. `sources` maps an allergen to the lines carrying it.
 */
export function allergenGaps(listedRaw: string[], sources: Map<string, string[]>): string[] {
  const listed = parseAllergens(listedRaw.join(",")), notes: string[] = [];
  if (!listed.length) return notes; // no list in the paste is not a claim of "none"
  // Gluten rides along with wheat, and allium/sulfites are kitchen extras ChatGPT rarely lists.
  const missing = listed.filter(key => !sources.has(key) && !(key === "gluten" && listed.includes("wheat")));
  if (missing.length) notes.push(`The recipe lists ${list(missing.map(label))}, but none of the matched ingredients is tagged with ${missing.length > 1 ? "them" : "it"}. Check for a wrong match or a missing tag.`);
  for (const [key, names] of sources) if (!listed.includes(key) && ALLERGENS.find(allergen => allergen.key === key)?.group === "major")
    notes.push(`${list([...new Set(names)])} ${new Set(names).size > 1 ? "carry" : "carries"} ${label(key)}, which the recipe doesn't list. Check that the match is right.`);
  return notes;
}

/** You can't get out more than went in. Speaks up only when every line has a known weight or volume. */
export function yieldCheck(lines: PlannedLine[], items: ImportItem[], yieldQty: number, yieldUnit: string): string | null {
  const family = unitFamily(yieldUnit);
  if (!lines.length || !(yieldQty > 0) || (family !== "weight" && family !== "volume")) return null;
  let ounces = 0;
  for (const line of lines) {
    const target = line.target, item = target.kind === "item" ? items.find(row => row.id === target.id) : undefined;
    // Fluid and weight ounces are counted alike: close enough for "is this possible?".
    const amount = convertQty(line.quantity, line.unit, "oz") ?? convertQty(line.quantity, line.unit, "fl oz") ?? (item ? convertIngredientQty(line.quantity, line.unit, "oz", item) : null);
    if (amount == null) return null;
    ounces += amount;
  }
  const base = family === "weight" ? "oz" : "fl oz", made = convertQty(yieldQty, yieldUnit, base)!;
  if (made <= ounces * 1.15) return null;
  const total = convertQty(ounces, base, yieldUnit)!;
  return `The ingredients add up to about ${Number(total.toFixed(total < 10 ? 2 : 0))} ${unitLabel(yieldUnit)}, but the yield says ${yieldQty} ${unitLabel(yieldUnit)}. Check the yield and the amounts.`;
}
