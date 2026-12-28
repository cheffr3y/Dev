import { buildCustomMenuPlan, menuStyle, type CustomMenuHeader, type CustomMenuLine, type CustomMenuRecipe } from "../menus/custom-menu";

export type WatchedCustomMenu = CustomMenuHeader & { id: string; name: string; date: Date; items: CustomMenuLine[] };

/**
 * What is over its food-cost target on upcoming custom menus, worst first. Each price is judged the way it is
 * charged: à la carte dishes and prepaid extras one by one, per-guest and ticketed menus as a whole. As on the
 * menu watchlist, only a complete cost can flag anything; a price without one is counted for review.
 */
export function buildCustomMenuWatchlist(menus: WatchedCustomMenu[], recipes: CustomMenuRecipe[], now = new Date()) {
  let needsReview = 0;
  const rows = menus.flatMap(menu => {
    const plan = buildCustomMenuPlan(menu, menu.items, recipes, now), style = menuStyle(menu.style);
    const found: Array<{ id: string; title: string; fcp: number }> = [];
    if (style !== "A_LA_CARTE" && menu.pricePerGuest) {
      const fcp = style === "TICKETED" ? (plan.ticket?.complete ? plan.ticket.highFcp : null) : plan.fcp;
      if (fcp == null) needsReview++;
      else found.push({ id: menu.id, title: style === "TICKETED" ? "Whole ticket" : "Whole menu, per guest", fcp });
    }
    for (const row of plan.rows) {
      // A per-guest dish may carry its recipe's own price, but no guest pays it.
      if (style === "PER_GUEST" || (style === "TICKETED" && row.price == null)) continue;
      if (row.fcp == null || !row.portionCostComplete) needsReview++;
      else found.push({ id: row.id, title: row.title, fcp: row.fcp });
    }
    return found.filter(row => row.fcp > menu.targetFcp).map(row => ({ ...row, menuId: menu.id, menuName: menu.name, date: menu.date, target: menu.targetFcp }));
  }).sort((a, b) => (b.fcp - b.target) - (a.fcp - a.target) || a.title.localeCompare(b.title));
  return { menus: menus.length, rows, needsReview };
}
