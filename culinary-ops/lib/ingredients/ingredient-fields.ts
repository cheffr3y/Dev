import { z } from "zod";
import { parseDiet } from "../recipes/diet";
import { serializeAllergens } from "../recipes/allergens";

export const INGREDIENT_CATEGORIES = ["Produce", "Protein", "Poultry", "Seafood", "Dairy", "Frozen", "Bakery", "Dry Goods", "Grains & Pasta", "Canned & Jarred", "Oils & Vinegars", "Spices & Seasonings", "Condiments & Sauces", "Baking", "Beverage", "Paper & Disposables", "Cleaning & Chemicals", "Other"];

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"), category: z.string().trim().min(1),
  unit: z.string().trim().min(1), unitCost: z.coerce.number().finite().min(0),
  packSize: z.string().trim().nullable(),
  sku: z.string().trim().nullable(), gcode: z.string().trim().nullable(), vendorId: z.string().trim().nullable(),
});
const packQty = z.coerce.number().finite().positive().nullable(), packUnit = z.string().trim().nullable();
const yieldPercent = z.coerce.number().finite().positive().max(100);
export function parseIngredientForm(form: FormData) {
  const nullable = (key: string) => form.get(key) || null;
  return { ...schema.parse({ name: form.get("name"), category: form.get("category") || "Other", unit: form.get("unit") || "each",
    unitCost: form.get("unitCost") || 0, packSize: nullable("packSize"),
    sku: nullable("sku"), gcode: nullable("gcode"), vendorId: nullable("vendorId") }),
    allergens: serializeAllergens(form.getAll("allergen").map(String)) || null,
    // Only forms that show these fields post them; others leave them alone.
    ...(form.has("packQty") ? { packQty: packQty.parse(nullable("packQty")) } : {}),
    ...(form.has("packUnit") ? { packUnit: packUnit.parse(nullable("packUnit")) } : {}),
    ...(form.has("yieldPercent") ? { yieldFactor: yieldPercent.parse(form.get("yieldPercent") || 100) / 100 } : {}),
    ...(form.has("diet") ? { diet: parseDiet(String(form.get("diet") ?? "")) } : {}) };
}

// "I checked the allergens and diet against the current product label."
export function ingredientReviewed(form: FormData) {
  return form.get("allergenReviewed") === "1";
}
