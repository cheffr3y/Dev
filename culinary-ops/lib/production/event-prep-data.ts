import { prisma } from "../db/prisma";
import { isoDate } from "../banquets/banquet-week";
import type { Plan } from "../dashboard/plans";
import { byproductBalances, byproductSelect, byproductUseSelect } from "../recipes/byproducts";
import { buildPrepPlan, wallTime, type StepKind } from "./prep-timeline";
import { loadProductionPlanning } from "./production-planning-data";

/** One event's prep: the same amounts production planning and the packets use, counted back from service. */
export async function loadEventPrep(plan: Plan) {
  const day = isoDate(plan.date);
  const [planning, rows, done] = await Promise.all([
    loadProductionPlanning(day, day),
    prisma.recipe.findMany({ select: {
      id: true, name: true, yieldQty: true, yieldUnit: true, prepMinutes: true, cookMinutes: true, instructions: true,
      timeSteps: { orderBy: { sortOrder: "asc" }, select: { label: true, kind: true, minutes: true } },
      items: { orderBy: { sortOrder: "asc" }, select: { quantity: true, unit: true, note: true, item: { select: { name: true } } } },
      components: { select: { childId: true, quantity: true, unit: true, child: { select: { name: true } } } },
      byproducts: { ...byproductSelect, where: {} /* a retired one still in use counts too */ }, byproductUses: byproductUseSelect,
    } }),
    prisma.eventPrepDone.findMany({ where: { eventKey: plan.key }, select: { recipeId: true, doneAt: true, userName: true } }),
  ]);
  const recipes = rows.map((recipe) => ({ ...recipe, timeSteps: recipe.timeSteps.map((step) => ({ ...step, kind: step.kind as StepKind })) }));
  const lines = planning.sources.find((source) => source.id === plan.key)?.lines ?? [];
  const service = plan.serviceClock ? wallTime(day, plan.serviceClock) : null;
  return {
    items: buildPrepPlan(lines, recipes, service), service, done,
    byId: new Map(recipes.map((recipe) => [recipe.id, recipe])),
    byproducts: byproductBalances(lines, recipes),
    skipped: lines.filter((line) => line.warning).map((line) => ({ name: line.name, why: line.warning! })),
  };
}
