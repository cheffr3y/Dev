import { allergenLabels, parseAllergens } from "./allergens";
import { money } from "./costing";

// Human-readable labels + formatters for the fields we diff on save.
const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  category: "Category",
  station: "Station",
  yieldQty: "Yield qty",
  yieldUnit: "Yield unit",
  menuPrice: "Menu price",
  instructions: "Method",
  prepMinutes: "Prep time",
  cookMinutes: "Cook time",
  productionPersonMinutes: "Production person-minutes",
  shelfLife: "Shelf life",
  storage: "Storage",
  allergens: "Allergens",
  criticalNotes: "Critical notes",
  holdLifeDays: "Hold life (days)",
  dietOverride: "Diet set by hand",
  dietOverrideNote: "Diet note",
};

function fmt(field: string, v: unknown): string {
  if (v == null || v === "") return "—";
  if (field === "menuPrice") return money(Number(v), 5);
  if (field === "instructions") {
    const n = String(v).split(/\r?\n/).filter((s) => s.trim()).length;
    return `${n} step${n === 1 ? "" : "s"}`;
  }
  if (field === "allergens") {
    return allergenLabels(parseAllergens(String(v))) || "—";
  }
  // Multi-line free-text fields read better as one line in the changelog diff.
  if (field === "storage" || field === "criticalNotes") {
    return String(v).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join(" · ");
  }
  return String(v);
}

// Compare the saved data against the previous row and describe what changed.
export function diffRecipe(prev: Record<string, unknown>, next: Record<string, unknown>): string[] {
  const lines: string[] = [];
  for (const key of Object.keys(FIELD_LABELS)) {
    if (!(key in next)) continue; // field not on this form; unchanged
    const a = prev[key] ?? null;
    const b = next[key] ?? null;
    if (key === "instructions") {
      if ((a ?? "") !== (b ?? "")) lines.push(`${FIELD_LABELS[key]} updated`);
      continue;
    }
    if (a !== b) lines.push(`${FIELD_LABELS[key]}: ${fmt(key, a)} → ${fmt(key, b)}`);
  }
  return lines;
}
