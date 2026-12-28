import { prisma } from "@/lib/db/prisma";
import { buildCustomMenuPlan } from "@/lib/menus/custom-menu";
import { customMenuLineInclude, customMenuRecipeSelect, loadCustomMenu } from "@/lib/menus/custom-menu-data";
import { menuBrief, menuExtras } from "./menu-brief";
import { readPlan } from "./proposal";
import type { MenuFood } from "./proposal-math";

export async function loadProposal(id: string) {
  const proposal = await prisma.eventProposal.findUnique({
    where: { id },
    include: { venue: true, customMenu: { select: { id: true, name: true, guestCount: true } }, event: { select: { id: true, name: true } } },
  });
  if (!proposal) return null;
  return { proposal, plan: readPlan(proposal.plan), menuFood: await menuFoodFor(proposal.customMenuId) };
}

// Food cost per guest, dishes and margins from the linked custom menu: the same costing the menu's own page shows.
export async function menuFoodFor(customMenuId: string | null): Promise<(MenuFood & { id: string; guestCount: number }) | null> {
  if (!customMenuId) return null;
  const { menu, recipes } = await loadCustomMenu(customMenuId);
  if (!menu) return null;
  const plan = buildCustomMenuPlan(menu, menu.items, recipes);
  return { id: menu.id, name: menu.name, guestCount: menu.guestCount, costPerGuest: plan.costPerGuest, complete: plan.ticket ? plan.ticket.complete : plan.costComplete, extras: menuExtras(plan), brief: menuBrief(menu, plan) };
}

// Food cost per guest for many menus at once (the menu picker): one recipe-catalog load, not one per menu.
export async function menuFoods(ids: string[]): Promise<Record<string, MenuFood>> {
  if (!ids.length) return {};
  const [menus, recipes] = await Promise.all([
    prisma.customMenu.findMany({ where: { id: { in: ids } }, include: { venue: true, items: { include: customMenuLineInclude, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } } }),
    prisma.recipe.findMany({ select: customMenuRecipeSelect, orderBy: { name: "asc" } }),
  ]);
  const out: Record<string, MenuFood> = {};
  for (const menu of menus) {
    const plan = buildCustomMenuPlan(menu, menu.items, recipes);
    out[menu.id] = { name: menu.name, costPerGuest: plan.costPerGuest, complete: plan.ticket ? plan.ticket.complete : plan.costComplete, extras: menuExtras(plan), brief: menuBrief(menu, plan) };
  }
  return out;
}

// Rooms and kitchens are Venue rows (rooms sit under a property). Labels read "Zimmerman (The Station)".
export async function roomChoices() {
  const venues = await prisma.venue.findMany({
    where: { standardKey: { not: null } },
    select: { id: true, name: true, code: true, parentId: true, sortOrder: true, parent: { select: { name: true } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return venues.map(v => ({ id: v.id, label: v.parent ? `${v.name} (${v.parent.name})` : v.name, code: v.code, isRoom: !!v.parentId }));
}
export type RoomChoice = Awaited<ReturnType<typeof roomChoices>>[number];
