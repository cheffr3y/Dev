import type { MenuRolloutPlan, RolloutRecipe } from "./menu-rollout";

// `recipes` is kept for callers; completeness now comes from the plan's shared cost status.
export function buildMenuMarginMatrix(plan: MenuRolloutPlan, _recipes: RolloutRecipe[], target: number) {
  const rows = plan.rows.map(row => {
    // Same completeness rule as every other cost surface (buildCostStatus via the rollout plan).
    const reliable = row.fcp != null && Number.isFinite(row.fcp) && row.effectiveMenuPrice! > 0 && row.costComplete;
    return { id: row.id, section: row.section, fcp: reliable ? row.fcp : null, margin: reliable ? row.grossMargin : null,
      stale: !!row.priceGaps.stale.size, overTarget: reliable && row.fcp! > target };
  });
  const average = (values: (number | null)[]) => {
    const known = values.filter((value): value is number => value != null && Number.isFinite(value));
    return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
  };
  return { rows, averageFcp: average(rows.map(row => row.fcp)), averageMargin: average(rows.map(row => row.margin)),
    needsReview: rows.filter(row => row.fcp == null).length,
    categories: plan.sections.map(section => {
      const selected = rows.filter(row => row.section === section.name);
      return { name: section.name, count: selected.length, reviewedCount: selected.filter(row => row.fcp != null).length,
        averageFcp: average(selected.map(row => row.fcp)), averageMargin: average(selected.map(row => row.margin)),
        overTarget: selected.filter(row => row.overTarget).length };
    }) };
}
