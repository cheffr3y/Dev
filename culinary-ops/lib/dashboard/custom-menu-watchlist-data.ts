import { prisma } from "../db/prisma";
import { customMenuLineInclude, customMenuRecipeSelect } from "../menus/custom-menu-data";
import { buildCustomMenuWatchlist } from "./custom-menu-watchlist";

/** Every venue, like the rest of Today. A draft is still an idea, so only confirmed, dated menus count. */
export async function loadCustomMenuWatchlist(today: Date) {
  const found = await prisma.customMenu.findMany({
    where: { status: "CONFIRMED", date: { gte: today } },
    include: { items: { include: customMenuLineInclude } },
    orderBy: [{ date: "asc" }, { name: "asc" }],
  });
  const menus = found.flatMap(menu => menu.date ? [{ ...menu, date: menu.date }] : []);
  const recipes = menus.some(menu => menu.items.length) ? await prisma.recipe.findMany({ select: customMenuRecipeSelect }) : [];
  return buildCustomMenuWatchlist(menus, recipes);
}
