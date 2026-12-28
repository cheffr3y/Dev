import { splitStep, joinStep } from "../../lib/recipes/method";

// The real recipe text was removed from this public repository on 2026-12-28; the corrections had long
// been applied. Every dish, step and number below is made up, so this no longer matches live records.
export const ANNEX_METHODS = {
  BSA: { name: "Plated, Test Shrimp", prepMinutes: 3, cookMinutes: 6, steps: [
    ["Heat base", "Heat the made-up base until hot."], ["Dress shrimp", "Fold the test shrimp with dressing."],
    ["Plate", "Arrange on a chilled plate."], ["Finish", "Garnish and send."],
  ] },
  PPF: { name: "Plated, Test Bites", prepMinutes: 2, cookMinutes: 6, steps: [
    ["Fry bites", "Fry at 350°F until at least 165°F internal."], ["Drain", "Drain on a rack."],
    ["Plate", "Arrange on a plate."], ["Finish", "Add 3 g Test Topping and send."],
  ] },
  PB6: { name: "Plated, Test Roots", prepMinutes: 2, cookMinutes: 5, steps: [
    ["Sear roots", "Sear until hot."], ["Plate sauce", "Spread the sauce."], ["Arrange", "Arrange the roots."], ["Finish", "Garnish and send."],
  ] },
  PCB: { name: "Plated, Test Beef", prepMinutes: 3, cookMinutes: 6, steps: [
    ["Season", "Season the test beef."], ["Sear", "Sear until hot."], ["Fry", "Fry at 355°F for 3–5 min."], ["Plate", "Plate and send."],
  ] },
  CAW: { name: "Test Herb Sauce", prepMinutes: 15, cookMinutes: 5, steps: [
    ["Prep herbs", "Wash the herbs."], ["Toast nuts", "Toast until golden."], ["Blend", "Blend to a paste."], ["Season", "Season and chill."],
  ] },
} as const;

export const ANNEX_SERVICE_COPY = {
  PPF: "Test bites with a made-up dip.",
  PCB: "Test beef with made-up sides.",
} as const;

export function cleanedAnnexInstructions(code: string, instructions: string | null) {
  const lines = (instructions ?? "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (code === "GCS" || code === "SVC") {
    const clean = lines.filter(line => !/^(?:\d+[.)]\s*)?(?:[—–-]\s*)?Migrated notes(?:\s*[—–-])?$/i.test(line)
      && !/^(?:\d+[.)]\s*)?Recipe type:\s*batch$/i.test(line));
    if (code === "GCS") return clean.join("\n");
    const headings = ["Prep Roots", "Bag Roots", "Bag & Season", "Seal Bags", "Prepare Water Bath", "Sous Vide", "Sous Vide", "Chill Roots", "Prepare for Service", "Transfer to Pan", "Glaze for Service", "Season & Serve"];
    return clean.map((line, index) => {
      const parsed = splitStep(line.replace(/^\d+[.)]\s*/, ""));
      return joinStep(parsed.action && !/^Step \d+$/i.test(parsed.action) ? parsed.action : headings[index] ?? "Prepare Roots", parsed.detail);
    }).join("\n");
  }
  if (code === "GRG") return (instructions ?? "").replace(/crème fraîche/gi, "sour cream");
  return instructions ?? "";
}

export function missingAnnexMethod(code: string, instructions: string | null) {
  if ((instructions ?? "").trim() && instructions?.trim() !== "No method recorded.") return null;
  const spec = ANNEX_METHODS[code as keyof typeof ANNEX_METHODS];
  return spec ? { instructions: spec.steps.map(([action, detail]) => joinStep(action, detail)).join("\n"), prepMinutes: spec.prepMinutes, cookMinutes: spec.cookMinutes } : null;
}
