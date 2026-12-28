import { convertQty } from "../recipes/units";
import { methodParts } from "../recipes/method-cues";

// Prep for one event, counted back from service. Times here are wall-clock minutes: the kitchen's own
// clock, written as if it were UTC, so 5 pm is 5 pm whatever the server thinks.

export type StepKind = "HANDS_ON" | "WAITING";
export type TimeStep = { label: string; kind: StepKind; minutes: number };
export type PrepRecipe = {
  id: string; name: string; yieldQty: number; yieldUnit: string;
  prepMinutes: number | null; cookMinutes: number | null; timeSteps: TimeStep[];
  components: { childId: string; quantity: number; unit: string }[];
};
export type PrepLine = { id: string; recipeId: string | null; name: string; quantity: number | null; unit: string };
export type PrepBar = TimeStep & { start: number; end: number };
export type PrepItem = {
  recipeId: string; name: string;
  /** null when an amount can't be worked out: a unit that doesn't convert, or no quantity yet. */
  batches: number | null; yieldQty: number; yieldUnit: string;
  usedIn: string[]; // the dishes it ends up in; empty when it is itself on the menu
  bars: PrepBar[]; // empty: no time set, or no service time to count back from
  minutes: number | null; // null: nobody has set a time
  start: number | null; due: number | null;
};

export const MINUTE = 60_000;
export const wallTime = (day: string, clock: string) => Date.parse(`${day}T${clock}:00Z`) / MINUTE;
/** Now on the kitchen's clock. */
export function wallNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((part) => [part.type, part.value]));
  return wallTime(`${parts.year}-${parts.month}-${parts.day}`, `${parts.hour}:${parts.minute}`);
}

/** The saved steps, or the recipe's own prep and cook time as one hands-on stretch. Empty means nobody has set a time. */
export function recipeSteps(recipe: Pick<PrepRecipe, "prepMinutes" | "cookMinutes" | "timeSteps">): TimeStep[] {
  const saved = recipe.timeSteps.filter((step) => step.minutes > 0);
  if (saved.length) return saved;
  const minutes = (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0);
  return minutes > 0 ? [{ label: "Prep and cook", kind: "HANDS_ON", minutes }] : [];
}

/** Every recipe the event needs, once each, with its total and the latest it can start. */
export function buildPrepPlan(lines: PrepLine[], recipes: PrepRecipe[], service: number | null): PrepItem[] {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const batches = new Map<string, number | null>(), dishes = new Map<string, Set<string>>(), onMenu = new Set<string>(), parents = new Map<string, Set<string>>();
  const visit = (id: string, amount: number | null, dish: string, path: Set<string>) => {
    const recipe = byId.get(id);
    if (!recipe || path.has(id)) return;
    const before = batches.has(id) ? batches.get(id)! : 0;
    batches.set(id, before == null || amount == null ? null : before + amount);
    if (path.size) dishes.set(id, (dishes.get(id) ?? new Set()).add(dish)); else onMenu.add(id);
    const next = new Set(path).add(id);
    for (const line of recipe.components) {
      const child = byId.get(line.childId);
      if (!child) continue;
      parents.set(child.id, (parents.get(child.id) ?? new Set()).add(id));
      visit(child.id, batchesFor(child, line.quantity, line.unit, amount), dish, next);
    }
  };
  for (const line of lines) {
    const recipe = line.recipeId ? byId.get(line.recipeId) : undefined;
    if (recipe && line.quantity !== 0) visit(recipe.id, line.quantity == null ? null : batchesFor(recipe, line.quantity, line.unit, 1), line.name, new Set());
  }

  // Something is due when the first thing that uses it starts, or at service if it goes straight out.
  const due = new Map<string, number>();
  const startOf = (id: string, path: Set<string>): number => dueOf(id, path) - recipeSteps(byId.get(id)!).reduce((sum, step) => sum + step.minutes, 0);
  const dueOf = (id: string, path: Set<string>): number => {
    const known = due.get(id);
    if (known != null) return known;
    if (path.has(id)) return service!;
    const next = new Set(path).add(id), users = [...parents.get(id) ?? []].filter((parent) => batches.has(parent) && !next.has(parent)).map((parent) => startOf(parent, next));
    const at = Math.min(service!, ...users);
    if (!path.size) due.set(id, at);
    return at;
  };

  return [...batches].map(([id, amount]) => {
    const recipe = byId.get(id)!, steps = recipeSteps(recipe), minutes = steps.length ? steps.reduce((sum, step) => sum + step.minutes, 0) : null;
    const end = service == null ? null : dueOf(id, new Set()), start = end == null || minutes == null ? null : end - minutes;
    let at = start ?? 0;
    const bars = start == null ? [] : steps.map((step) => { const bar = { ...step, start: at, end: at + step.minutes }; at = bar.end; return bar; });
    return { recipeId: id, name: recipe.name, batches: amount, yieldQty: recipe.yieldQty, yieldUnit: recipe.yieldUnit, usedIn: [...dishes.get(id) ?? []].sort((a, b) => a.localeCompare(b)), bars, minutes, start, due: end };
  }).sort((a, b) => Number(a.minutes == null) - Number(b.minutes == null) || (a.start ?? 0) - (b.start ?? 0) || a.name.localeCompare(b.name));
}

function batchesFor(recipe: PrepRecipe, quantity: number, unit: string, times: number | null): number | null {
  const converted = recipe.yieldQty > 0 ? convertQty(quantity, unit, recipe.yieldUnit) : null;
  return times == null || converted == null || !Number.isFinite(converted) ? null : converted / recipe.yieldQty * times;
}

/** Prep whose latest start falls before the end of today, still not done. */
export function mustStartToday(items: PrepItem[], done: Set<string>, now: number): PrepItem[] {
  const tomorrow = (Math.floor(now / 1440) + 1) * 1440;
  return items.filter((item) => item.start != null && item.start < tomorrow && !done.has(item.recipeId));
}

const WAITS = /\b(thaw|brine|soak|rest|freez\w*|frozen|chill|refrigerat\w*|cool|marinat\w*|proof|rise|ferment|pickle|cure|steep|set|overnight|hang|dry)\b/i;
/**
 * Times written in a method, for a person to check and save. Nothing uses these by itself. A range takes
 * its longer end; "overnight" has no number, so its minutes stay blank.
 */
export function methodTimeSuggestions(instructions: string | null): { label: string; kind: StepKind; minutes: number | null }[] {
  return (instructions ?? "").split(/\r?\n/).flatMap((line) => {
    const step = line.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, "").trim();
    const times = methodParts(step).filter((part) => part.strong && /\b(min|hour|hr|day|overnight)/i.test(part.text));
    if (!times.length) return [];
    const minutes = times.map((part) => longest(part.text));
    return [{ label: step.length > 80 ? `${step.slice(0, 79).trimEnd()}…` : step, kind: WAITS.test(step) ? "WAITING" as const : "HANDS_ON" as const,
      minutes: minutes.some((value) => value == null) ? null : minutes.reduce<number>((sum, value) => sum + value!, 0) }];
  });
}
function longest(text: string): number | null {
  const found = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)/gi)];
  if (!found.length || /[¼½¾/]/.test(text)) return null;
  return Math.round(found.reduce((sum, [, amount, unit]) => sum + Number(amount) * (/^d/i.test(unit) ? 1440 : /^h/i.test(unit) ? 60 : 1), 0)) || null;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "5 pm", "7:30 am" */
export function clockText(at: number) {
  const minute = ((at % 1440) + 1440) % 1440, hour = Math.floor(minute / 60), rest = Math.round(minute % 60);
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`;
}
/** "today", "Tuesday", or "Jan 4" when it's more than six days off. */
export function dayText(at: number, now: number) {
  const day = Math.floor(at / 1440), gap = day - Math.floor(now / 1440);
  if (gap === 0) return "today";
  if (gap === 1) return "tomorrow";
  if (gap > 1 && gap < 7) return DAY_NAMES[(day + 4) % 7];
  return new Date(at * MINUTE).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
export function durationText(minutes: number) {
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60), rest = Math.round(minutes % 60);
  return [days && `${days} ${days === 1 ? "day" : "days"}`, hours && `${hours} ${hours === 1 ? "hour" : "hours"}`, rest && `${rest} minutes`].filter(Boolean).join(" ") || "0 minutes";
}
