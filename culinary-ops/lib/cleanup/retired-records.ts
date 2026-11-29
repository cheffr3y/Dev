import type { PrismaClient } from "@prisma/client";

// Roadmap 3.6 (Jeff, 2026-11-29: export, then clear). The Inventory and Order
// Guide pages were retired in 1.3; their rows stayed behind and blocked deleting
// or merging the ingredients they name. An admin downloads them as CSV from
// Cleanup, then clears them. Menu-rollout and festival order guides are other
// tables and are never touched here.

type Db = Pick<PrismaClient, "inventoryItem" | "orderGuide" | "orderGuideLine" | "$transaction">;

export const RETIRED_CSV_HEADERS = ["Record", "Venue", "Order guide", "Vendor", "Ingredient", "On hand", "Par", "Unit", "Sort", "Last updated"] as const;

export type RetiredRow = {
  record: "Inventory" | "Order guide line" | "Order guide (no lines)";
  venue: string; guide: string; vendor: string; ingredient: string;
  onHand: number | null; par: number | null; unit: string; sort: number | null; updatedAt: Date | null;
};

// Quote every cell; prefix a quote on text a spreadsheet would run as a formula.
function cell(value: string | number | null) {
  const text = value == null ? "" : String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function retiredRecordsCsv(rows: RetiredRow[]) {
  const body = rows.map((row) => [row.record, row.venue, row.guide, row.vendor, row.ingredient, row.onHand, row.par, row.unit, row.sort,
    row.updatedAt ? row.updatedAt.toISOString() : null]);
  return [[...RETIRED_CSV_HEADERS], ...body].map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

export async function countRetiredRecords(db: Db) {
  const [inventory, guides, lines] = await Promise.all([db.inventoryItem.count(), db.orderGuide.count(), db.orderGuideLine.count()]);
  return { inventory, guides, lines, total: inventory + guides + lines };
}

export async function loadRetiredRecords(db: Db): Promise<RetiredRow[]> {
  const [inventory, guides] = await Promise.all([
    db.inventoryItem.findMany({
      select: { quantity: true, par: true, unit: true, updatedAt: true, venue: { select: { name: true } }, item: { select: { name: true } } },
      orderBy: [{ venue: { name: "asc" } }, { item: { name: "asc" } }],
    }),
    db.orderGuide.findMany({
      select: { name: true, updatedAt: true, venue: { select: { name: true } }, vendor: { select: { name: true } },
        lines: { select: { par: true, unit: true, sortOrder: true, item: { select: { name: true } } }, orderBy: [{ sortOrder: "asc" }, { item: { name: "asc" } }] } },
      orderBy: [{ venue: { name: "asc" } }, { name: "asc" }],
    }),
  ]);
  return [
    ...inventory.map((row): RetiredRow => ({ record: "Inventory", venue: row.venue.name, guide: "", vendor: "", ingredient: row.item.name,
      onHand: row.quantity, par: row.par, unit: row.unit, sort: null, updatedAt: row.updatedAt })),
    ...guides.flatMap((guide): RetiredRow[] => {
      const base = { venue: guide.venue.name, guide: guide.name, vendor: guide.vendor?.name ?? "", onHand: null, updatedAt: guide.updatedAt };
      if (!guide.lines.length) return [{ ...base, record: "Order guide (no lines)", ingredient: "", par: null, unit: "", sort: null }];
      return guide.lines.map((line) => ({ ...base, record: "Order guide line", ingredient: line.item.name, par: line.par, unit: line.unit, sort: line.sortOrder }));
    }),
  ];
}

export class RetiredRecordsChanged extends Error {}

// Deletes every retired row, but only if the counts still match what the admin
// saw (and exported). Anything added since would otherwise be lost unexported.
export async function clearRetiredRecords(db: Db, expected: { inventory: number; guides: number; lines: number }) {
  return db.$transaction(async (tx) => {
    const now = await countRetiredRecords(tx as unknown as Db);
    if (now.inventory !== expected.inventory || now.guides !== expected.guides || now.lines !== expected.lines) throw new RetiredRecordsChanged();
    const lines = await tx.orderGuideLine.deleteMany({});
    const guides = await tx.orderGuide.deleteMany({});
    const inventory = await tx.inventoryItem.deleteMany({});
    return { inventory: inventory.count, guides: guides.count, lines: lines.count };
  });
}
