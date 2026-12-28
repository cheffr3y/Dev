import { Prisma, type PrismaClient } from "@prisma/client";
import { parseAllergens, serializeAllergens } from "../recipes/allergens";
import { parseDiet, type Diet } from "../recipes/diet";
import { dismissedAllergens, suggestAllergens, untaggedHints } from "../recipes/allergen-suggestions";
import { suggestLabel } from "./label-suggestions";

// Saves behind the Cleanup label list. Diet, allergens and suggestions only change tags. The one thing
// that sets allergenReviewedAt is markLabelsChecked: a person saying they read these labels.

/** An ingredient's tags as the chef saw them. */
export type SeenLabel = { id: string; allergens: string; diet: string };
export type SeenSuggestion = SeenLabel & { suggested: { diet: Diet | null; allergens: string[] } };

export const labelTags = (item: { id: string; allergens: string | null; diet: string | null }): SeenLabel =>
  ({ id: item.id, allergens: parseAllergens(item.allergens).join(","), diet: parseDiet(item.diet) ?? "" });

/** Something moved since the page loaded. Nothing was saved. */
export class LabelsChanged extends Error {
  constructor(names: string[]) {
    super(names.length
      ? `Nothing was saved: ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""} changed since this page loaded. Look at the current tags, then try again.`
      : "Nothing was saved: some of these ingredients were deleted or merged since this page loaded. Look at the list, then try again.");
  }
}

// Lock the rows first, in one order, so two people saving at once take turns.
async function lockItems(tx: Prisma.TransactionClient, ids: string[]) {
  const wanted = [...new Set(ids)];
  await tx.$queryRaw`SELECT "id" FROM "Item" WHERE "id" IN (${Prisma.join(wanted)}) ORDER BY "id" FOR UPDATE`;
  const items = await tx.item.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, category: true, allergens: true, diet: true, vendorId: true, sku: true, allergenDismissals: true }, orderBy: { name: "asc" } });
  if (items.length !== wanted.length) throw new LabelsChanged([]);
  return items;
}

function assertSeen(items: Awaited<ReturnType<typeof lockItems>>, seen: SeenLabel[]) {
  const byId = new Map(seen.map((row) => [row.id, row]));
  const moved = items.filter((item) => { const now = labelTags(item), then = byId.get(item.id)!; return now.allergens !== then.allergens || now.diet !== then.diet; });
  if (moved.length) throw new LabelsChanged(moved.map((item) => item.name));
}

export async function setDiets(prisma: PrismaClient, ids: string[], diet: Diet | null) {
  await prisma.$transaction(async (tx) => {
    const items = await lockItems(tx, ids);
    await tx.item.updateMany({ where: { id: { in: items.map((item) => item.id) } }, data: { diet } });
  });
}

/** Applies only what the chef ticked or cleared, so a tag someone else just added stays. */
export async function changeAllergens(prisma: PrismaClient, id: string, change: { add: string[]; remove: string[] }) {
  await prisma.$transaction(async (tx) => {
    const [item] = await lockItems(tx, [id]);
    const keys = new Set(parseAllergens(item.allergens));
    for (const key of change.remove) keys.delete(key);
    for (const key of change.add) keys.add(key);
    await tx.item.update({ where: { id }, data: { allergens: serializeAllergens(keys) || null } });
  });
}

export type Person = { id: string; name?: string | null };
/** The suggestion on screen no longer applies: tagged, dismissed or renamed since. Nothing was saved. */
export class SuggestionGone extends Error {}

type LockedItem = Awaited<ReturnType<typeof lockItems>>[number];
const logTag = (tx: Prisma.TransactionClient, item: LockedItem, allergen: string, user: Person, after: string) =>
  tx.allergenTagChange.create({ data: { itemId: item.id, allergen, before: item.allergens, after, userId: user.id, userName: user.name ?? null } });

/** Adds one suggested tag to one ingredient because a person pressed the button. Never marks the label checked. */
export async function addSuggestedTag(prisma: PrismaClient, input: { itemId: string; allergen: string; user: Person }) {
  await prisma.$transaction(async (tx) => {
    const [item] = await lockItems(tx, [input.itemId]);
    // Someone else may have added it a moment ago; the tag is what matters.
    if (parseAllergens(item.allergens).includes(input.allergen)) return;
    if (!suggestAllergens(item).some((hint) => hint.key === input.allergen)) throw new SuggestionGone(`${item.name} changed since this page loaded, so nothing was tagged. Reload and look again.`);
    const after = serializeAllergens([...parseAllergens(item.allergens), input.allergen]);
    await tx.item.update({ where: { id: item.id }, data: { allergens: after } });
    await logTag(tx, item, input.allergen, input.user, after);
  });
}

/** "This doesn't contain eggs", with a reason, for this name, vendor and item number only. Not a label check. */
export async function dismissSuggestion(prisma: PrismaClient, input: { itemId: string; allergen: string; reason: string; user: Person }) {
  await prisma.$transaction(async (tx) => {
    const [item] = await lockItems(tx, [input.itemId]);
    if (!untaggedHints(item).some((hint) => hint.key === input.allergen)) throw new SuggestionGone(`${item.name} changed since this page loaded, so nothing was dismissed. Reload and look again.`);
    await tx.allergenDismissal.create({ data: { itemId: item.id, allergen: input.allergen, reason: input.reason, itemName: item.name, vendorId: item.vendorId, sku: item.sku, userId: input.user.id, userName: input.user.name ?? null } });
  });
}

/** Fills in exactly the suggestions that were on screen: never replaces a diet, never removes an allergen. */
export async function acceptSuggestions(prisma: PrismaClient, rows: SeenSuggestion[], user?: Person) {
  await prisma.$transaction(async (tx) => {
    const items = await lockItems(tx, rows.map((row) => row.id));
    assertSeen(items, rows);
    const shown = new Map(rows.map((row) => [row.id, row.suggested]));
    const now = items.map((item) => ({ item, hint: suggestLabel({ ...item, dismissed: dismissedAllergens(item, item.allergenDismissals) }) }));
    const moved = now.filter(({ item, hint }) => { const then = shown.get(item.id)!; return !hint || hint.diet !== then.diet || hint.allergens.join() !== then.allergens.join(); });
    if (moved.length) throw new LabelsChanged(moved.map(({ item }) => item.name));
    for (const { item, hint } of now) {
      await tx.item.update({ where: { id: item.id }, data: {
        ...(hint!.diet ? { diet: hint!.diet } : {}),
        ...(hint!.allergens.length ? { allergens: serializeAllergens([...parseAllergens(item.allergens), ...hint!.allergens]) } : {}),
      } });
      if (user) for (const allergen of hint!.allergens) await logTag(tx, item, allergen, user, serializeAllergens([...parseAllergens(item.allergens), ...hint!.allergens]));
    }
  });
}

/** All or nothing, and only while the tags still read the way the chef saw them when they confirmed. */
export async function markLabelsChecked(prisma: PrismaClient, rows: SeenLabel[], now = new Date()) {
  await prisma.$transaction(async (tx) => {
    const items = await lockItems(tx, rows.map((row) => row.id));
    assertSeen(items, rows);
    await tx.item.updateMany({ where: { id: { in: items.map((item) => item.id) } }, data: { allergenReviewedAt: now } });
  });
}
