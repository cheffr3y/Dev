import { prisma } from "../db/prisma";
import { mergePlans } from "./plans";

/** Every venue, from today on, however far ahead. Drafts and planned dates come back unconfirmed. */
export async function loadPlans(today: Date) {
  const where = { date: { gte: today }, status: { in: ["PLANNED", "CONFIRMED"] as ("PLANNED" | "CONFIRMED")[] } };
  const select = { id: true, name: true, date: true, status: true };
  const [banquets, events, menus, festivals] = await Promise.all([
    prisma.banquet.findMany({ where, select: { ...select, serviceClock: true, timeLabel: true } }),
    prisma.event.findMany({ where, select: { ...select, banquetId: true, customMenuId: true } }),
    prisma.customMenu.findMany({ where: { date: { gte: today }, status: { in: ["DRAFT", "CONFIRMED"] } }, select: { ...select, serviceClock: true, serviceTime: true } }),
    prisma.festival.findMany({ where, select: { ...select, serviceClock: true } }),
  ]);
  const confirmed = (row: { status: string }) => row.status === "CONFIRMED";
  return mergePlans([
    ...banquets.map((row) => ({ kind: "Banquet" as const, id: row.id, name: row.name, date: row.date, confirmed: confirmed(row), serviceClock: row.serviceClock, timeText: row.timeLabel })),
    ...menus.flatMap((row) => row.date ? [{ kind: "Custom menu" as const, id: row.id, name: row.name, date: row.date, confirmed: confirmed(row), serviceClock: row.serviceClock, timeText: row.serviceTime }] : []),
    ...festivals.map((row) => ({ kind: "Festival" as const, id: row.id, name: row.name, date: row.date, confirmed: confirmed(row), serviceClock: row.serviceClock, timeText: null })),
  ], events.map((row) => ({ id: row.id, name: row.name, date: row.date, confirmed: confirmed(row), timeText: null, banquetId: row.banquetId, customMenuId: row.customMenuId })));
}
