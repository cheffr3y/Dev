"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActiveUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { buildCustomMenuPlan } from "@/lib/menus/custom-menu";
import { loadCustomMenu } from "@/lib/menus/custom-menu-data";
import { applyResults, projectedDishes, readRecap, recapReady, relockDishes, type EventRecap } from "@/lib/menus/custom-menu-recap";

const text = z.string().max(20);
const schema = z.object({
  id: z.string().min(1).max(100), savedAt: z.string().max(40).nullable(), relock: z.boolean(),
  guests: text, notes: z.string().max(5000), dishes: z.record(z.string().max(100), z.object({ sold: text, sales: text })),
  extras: z.array(z.object({ title: z.string().max(200), price: text, cost: text, sold: text, sales: text })).max(100),
});

/** The first save locks the projection; later ones change only the results, unless asked to relock. */
export async function saveRecap(input: z.input<typeof schema>): Promise<{ error: string }> {
  const user = await requireActiveUser("MANAGER");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "Those results couldn't be read. Check for very long entries and try again." };
  const { id, savedAt, relock, ...typed } = parsed.data;
  const { menu, recipes } = await loadCustomMenu(id);
  if (!menu) return { error: "This menu no longer exists." };
  const fresh = projectedDishes(buildCustomMenuPlan(menu, menu.items, recipes));
  const reply = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "CustomMenu" WHERE id = ${id} FOR UPDATE`;
    const row = await tx.customMenu.findUnique({ where: { id }, select: { recap: true, style: true, status: true, date: true } });
    if (!row) return { error: "This menu no longer exists." };
    const before = readRecap(row.recap);
    if (row.recap != null && !before) return { error: "The saved recap can't be read, so it was left alone." };
    if (!before && !recapReady(row)) return { error: "Results can be entered from the day of the event, on an à la carte menu." };
    if ((before?.savedAt ?? null) !== savedAt) return { error: "Someone else saved results since you opened this page. Copy your numbers, reload, and try again." };
    const results = applyResults(before?.dishes ?? fresh, typed);
    if (!results.ok) return { error: results.error };
    const now = new Date().toISOString(), lock = !before || relock;
    const recap: EventRecap = {
      version: 1, lockedAt: lock ? now : before.lockedAt, savedAt: now, savedBy: user.name ?? null,
      targetFcp: lock ? menu.targetFcp : before.targetFcp, guests: results.guests, notes: results.notes,
      dishes: before && relock ? relockDishes(results.dishes, fresh) : results.dishes,
    };
    await tx.customMenu.update({ where: { id }, data: { recap } });
    return { error: "" };
  });
  if (!reply.error) { revalidatePath("/custom-menus"); revalidatePath(`/custom-menus/${id}`); revalidatePath(`/custom-menus/${id}/recap`); }
  return reply;
}
