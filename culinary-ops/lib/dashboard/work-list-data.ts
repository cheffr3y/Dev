import { byproductUseSelect } from "../recipes/byproducts";
import { prisma } from "../db/prisma";
import { baselineChanges, baselineInclude, baselineSchema, captureBaseline } from "../banquets/banquet-baseline";
import { dishGapNames, type DishLine } from "../ingredients/ingredient-scope";
import { expectedOrdersTotal, menuStyle, needsGuestCount } from "../menus/custom-menu";
import { pulseDates } from "./morning-pulse";
import { buildWorkList, type WorkInvoices, type WorkPlan } from "./work-list";

// Roadmap 4.9: the facts behind Today's "Needs you now" list: this week's plans (same venue and status
// rules as the rest of Today), invoices waiting on review (managers), and price / label gaps on this
// week's dishes.
export async function loadWorkList(venueId: string | null, seesInvoices: boolean, now = new Date()) {
  const { start, end } = pulseDates(now);
  const date = { gte: start, lt: end };
  const status = { in: ["PLANNED", "CONFIRMED"] as ("PLANNED" | "CONFIRMED")[] };
  const venue = venueId ? { venueId } : {};
  const shared = venueId ? { OR: [{ venueId }, { venueId: null }] } : {};
  const [banquets, events, menus, festivals, invoices, recipes] = await Promise.all([
    prisma.banquet.findMany({ where: { date, status, ...venue }, include: baselineInclude }),
    prisma.event.findMany({ where: { date, status, ...venue }, select: { id: true, name: true, date: true, guestCount: true, banquetId: true, customMenuId: true, customMenu: { select: { style: true } } } }),
    prisma.customMenu.findMany({ where: { date, status: { in: ["DRAFT", "CONFIRMED"] }, ...shared }, select: { id: true, name: true, date: true, guestCount: true, style: true, items: { select: { recipeId: true, totalQty: true, expectedOrders: true, item: { select: { id: true, name: true, unitCost: true, priceUpdatedAt: true, allergenReviewedAt: true } } } } } }),
    prisma.festival.findMany({ where: { date, status, ...shared }, select: { id: true, name: true, date: true, menuItems: { select: { recipeId: true } } } }),
    seesInvoices ? prisma.invoiceDocument.groupBy({ by: ["reviewState"], where: { reviewState: { in: ["NEEDS_REVIEW", "IN_PROGRESS", "NEEDS_ATTENTION", "READY"] } }, _count: true }) : Promise.resolve(null),
    prisma.recipe.findMany({ select: { id: true, byproductUses: byproductUseSelect, components: { select: { childId: true } }, items: { select: { item: { select: { id: true, name: true, unitCost: true, priceUpdatedAt: true, allergenReviewedAt: true } } } } } }),
  ]);

  const plans: WorkPlan[] = [
    ...banquets.map(b => {
      const changes = b.baseline ? baselineChanges(b.baseline.snapshot, captureBaseline(b)) : [];
      const paxDelta = b.baseline ? b.guestCount - baselineSchema.parse(b.baseline.snapshot).guestCount : 0;
      return { kind: "Banquet" as const, id: b.id, name: b.name, date: b.date, href: `/banquets/${b.id}`, guestCount: b.guestCount, dishes: b.menuItems.length,
        beoChanges: changes.length ? { fields: changes.length, paxDelta } : null };
    }),
    ...events.map(e => ({ kind: "Event" as const, id: e.id, name: e.name, date: e.date, href: `/events/${e.id}`,
      // An à la carte menu runs on expected orders, so its event doesn't need a headcount either.
      guestCount: !e.banquetId && e.customMenu && menuStyle(e.customMenu.style) === "A_LA_CARTE" && e.guestCount <= 0 ? null : e.guestCount, dishes: null, linked: !!(e.banquetId || e.customMenuId) })),
    ...menus.flatMap(m => m.date ? [{ kind: "Custom menu" as const, id: m.id, name: m.name, date: m.date, href: `/custom-menus/${m.id}`,
      guestCount: needsGuestCount(m) ? m.guestCount : null, orders: menuStyle(m.style) === "A_LA_CARTE" ? expectedOrdersTotal(m.items) : null, dishes: m.items.length }] : []),
    ...festivals.map(f => ({ kind: "Festival" as const, id: f.id, name: f.name, date: f.date, href: `/festivals/${f.id}`, guestCount: null, dishes: f.menuItems.length })),
  ];

  const count = (state: string) => invoices?.find(row => row.reviewState === state)?._count ?? 0;
  const invoiceCounts: WorkInvoices | null = invoices ? { needsAttention: count("NEEDS_ATTENTION"), toReview: count("NEEDS_REVIEW") + count("IN_PROGRESS"), readyToFinish: count("READY") } : null;

  // Everything on this week's dishes, purchased ingredients served as they are included.
  const lines: DishLine[] = [...banquets.flatMap(b => b.menuItems.map(line => ({ recipeId: line.recipeId }))),
    ...menus.flatMap(m => m.items), ...festivals.flatMap(f => f.menuItems)];
  const gaps = dishGapNames(recipes, lines, now);

  return buildWorkList(start, plans, invoiceCounts, gaps);
}
