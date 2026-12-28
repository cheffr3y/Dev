import assert from "node:assert/strict";
import test from "node:test";
import { buildPrepPlan, clockText, dayText, durationText, methodTimeSuggestions, mustStartToday, recipeSteps, wallNow, wallTime, type PrepRecipe } from "./prep-timeline";

const recipe = (id: string, data: Partial<PrepRecipe> = {}): PrepRecipe => ({ id, name: id, yieldQty: 1, yieldUnit: "qt", prepMinutes: null, cookMinutes: null, timeSteps: [], components: [], ...data });
const service = wallTime("2027-03-12", "17:00");
const line = (recipeId: string, quantity: number | null, unit = "qt") => ({ id: recipeId, recipeId, name: `${recipeId} dish`, quantity, unit });

test("prep counts back from service, through whatever uses it", () => {
  const plan = buildPrepPlan([line("tart", 4), line("salad", 2)], [
    recipe("tart", { timeSteps: [{ label: "Fill and bake", kind: "HANDS_ON", minutes: 60 }], components: [{ childId: "cherries", quantity: 1, unit: "cup" }] }),
    recipe("salad", { components: [{ childId: "cherries", quantity: 2, unit: "cup" }] }),
    recipe("cherries", { timeSteps: [{ label: "Thaw", kind: "WAITING", minutes: 1440 }, { label: "Brine", kind: "HANDS_ON", minutes: 15 }] }),
  ], service);
  const cherries = plan.find((item) => item.recipeId === "cherries")!;
  assert.equal(cherries.batches, 2, "4 × 1 cup and 2 × 2 cups is 2 quarts"); assert.deepEqual(cherries.usedIn, ["salad dish", "tart dish"]);
  assert.equal(cherries.due, service - 60, "ready when the tart starts, not at service");
  assert.deepEqual(cherries.bars.map((bar) => [bar.kind, bar.start - service, bar.end - service]), [["WAITING", -1515, -75], ["HANDS_ON", -75, -60]]);
  assert.deepEqual(plan.map((item) => item.recipeId), ["cherries", "tart", "salad"], "earliest start first, and no time set goes last");
  const salad = plan.find((item) => item.recipeId === "salad")!; assert.deepEqual([salad.minutes, salad.start, salad.bars.length], [null, null, 0], "no time is never zero minutes");
});

test("prep and cook time stand in for steps, and unknown amounts stay unknown", () => {
  assert.deepEqual(recipeSteps(recipe("stock", { prepMinutes: 20, cookMinutes: 60 })), [{ label: "Prep and cook", kind: "HANDS_ON", minutes: 80 }]);
  assert.deepEqual(recipeSteps(recipe("stock", { prepMinutes: 0 })), []);
  const [stock] = buildPrepPlan([line("stock", 3, "each")], [recipe("stock", { cookMinutes: 60 })], null);
  assert.deepEqual([stock.batches, stock.minutes, stock.start], [null, 60, null], "no service time, nothing to count back from");
  assert.deepEqual(buildPrepPlan([line("a", 1)], [recipe("a", { cookMinutes: 5, components: [{ childId: "b", quantity: 1, unit: "qt" }] }), recipe("b", { components: [{ childId: "a", quantity: 1, unit: "qt" }] })], service).map((item) => item.recipeId).sort(), ["a", "b"], "a loop ends");
});

test("what must start today, on the kitchen's clock", () => {
  const now = wallNow(new Date("2027-03-11T04:30:00Z")); // 10:30 pm on the 10th in Chicago
  assert.equal(now, wallTime("2027-03-10", "22:30"));
  const plan = buildPrepPlan([line("a", 1), line("b", 1)], [recipe("a", { timeSteps: [{ label: "Cure", kind: "WAITING", minutes: 2880 }] }), recipe("b", { cookMinutes: 60 })], service);
  assert.deepEqual(mustStartToday(plan, new Set(), now).map((item) => item.recipeId), ["a"]); assert.deepEqual(mustStartToday(plan, new Set(["a"]), now), []);
  assert.deepEqual([clockText(service), clockText(wallTime("2027-03-12", "00:05")), dayText(service, now), dayText(now, now), dayText(now + 1440, now), dayText(now + 14400, now)], ["5 pm", "12:05 am", "Friday", "today", "tomorrow", "Mar 20"]);
  assert.equal(durationText(1515), "1 day 1 hour 15 minutes");
});

test("times in a method are only offered, longest end first and blank when there's no number", () => {
  assert.deepEqual(methodTimeSuggestions("1. Thaw covered at 41°F, 12 to 24 hours.\n2. Dice the onion.\n3. Simmer 25 minutes.\n4. Rest overnight."), [
    { label: "Thaw covered at 41°F, 12 to 24 hours.", kind: "WAITING", minutes: 1440 },
    { label: "Simmer 25 minutes.", kind: "HANDS_ON", minutes: 25 },
    { label: "Rest overnight.", kind: "WAITING", minutes: null },
  ]);
});
