import { prisma } from "../db/prisma";
import { baselineChanges, baselineInclude, baselineSchema, captureBaseline } from "../banquets/banquet-baseline";
import { priceGapNames } from "../recipes/costing";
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
    prisma.event.findMany({ where: { date, status, ...venue }, select: { id: true, name: true, date: true, guestCount: true, banquetId: true, customMenuId: true } }),
    prisma.customMenu.findMany({ where: { date, status: { in: ["DRAFT", "CONFIRMED"] }, ...shared }, select: { id: true, name: true, date: true, guestCount: true, items: { select: { recipeId: true, totalQty: true } } } }),
    prisma.festival.findMany({ where: { date, status, ...shared }, select: { id: true, name: true, date: true, menuItems: { select: { recipeId: true } } } }),
    seesInvoices ? prisma.invoiceDocument.groupBy({ by: ["reviewState"], where: { reviewState: { in: ["NEEDS_REVIEW", "IN_PROGRESS", "NEEDS_ATTENTION", "READY"] } }, _count: true }) : Promise.resolve(null),
    prisma.recipe.findMany({ select: { id: true, components: { select: { childId: true } }, items: { select: { item: { select: { id: true, name: true, unitCost: true, priceUpdatedAt: true, allergenReviewedAt: true } } } } } }),
  ]);

  const plans: WorkPlan[] = [
    ...banquets.map(b => {
      const changes = b.baseline ? baselineChanges(b.baseline.snapshot, captureBaseline(b)) : [];
      const paxDelta = b.baseline ? b.guestCount - baselineSchema.parse(b.baseline.snapshot).guestCount : 0;
      return { kind: "Banquet" as const, id: b.id, name: b.name, date: b.date, href: `/banquets/${b.id}`, guestCount: b.guestCount, dishes: b.menuItems.length,
        beoChanges: changes.length ? { fields: changes.length, paxDelta } : null };
    }),
    ...events.map(e => ({ kind: "Event" as const, id: e.id, name: e.name, date: e.date, href: `/events/${e.id}`, guestCount: e.guestCount, dishes: null, linked: !!(e.banquetId || e.customMenuId) })),
    // A custom menu needs a headcount only when some line is per guest.
    ...menus.flatMap(m => m.date ? [{ kind: "Custom menu" as const, id: m.id, name: m.name, date: m.date, href: `/custom-menus/${m.id}`,
      guestCount: m.items.some(line => !(line.totalQty != null && line.totalQty > 0)) ? m.guestCount : null, dishes: m.items.length }] : []),
    ...festivals.map(f => ({ kind: "Festival" as const, id: f.id, name: f.name, date: f.date, href: `/festivals/${f.id}`, guestCount: null, dishes: f.menuItems.length })),
  ];

  const count = (state: string) => invoices?.find(row => row.reviewState === state)?._count ?? 0;
  const invoiceCounts: WorkInvoices | null = invoices ? { needsAttention: count("NEEDS_ATTENTION"), toReview: count("NEEDS_REVIEW") + count("IN_PROGRESS"), readyToFinish: count("READY") } : null;

  const rootIds = new Set([...banquets.flatMap(b => b.menuItems.map(line => line.recipeId)), ...menus.flatMap(m => m.items.flatMap(line => line.recipeId ? [line.recipeId] : [])),
    ...festivals.flatMap(f => f.menuItems.flatMap(line => line.recipeId ? [line.recipeId] : []))]);
  const nameByItemId = new Map(recipes.flatMap(r => r.items.map(({ item }) => [item.id, item.name] as const)));
  const gaps = rootIds.size ? priceGapNames(recipes.map(r => ({ id: r.id, components: r.components,
    items: r.items.map(({ item }) => ({ itemId: item.id, unitCost: item.unitCost, priceUpdatedAt: item.priceUpdatedAt, allergenReviewedAt: item.allergenReviewedAt })) })), rootIds, nameByItemId, now)
    : { unpriced: [], stale: [], unreviewed: [], reviewStale: [] };

  return buildWorkList(start, plans, invoiceCounts, gaps);
}
