import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { SaveReply } from "../workspace/row-saves";
import { DISH_FIELDS, dishValues, readDishChange, type DishField } from "./custom-menu-dish";

const patchSchema = z.partialRecord(z.enum(DISH_FIELDS as [DishField, ...DishField[]]), z.string().max(5000));

/** Save only the fields that changed, so two people editing different parts of a dish both keep their work. */
export async function saveDishChange(prisma: PrismaClient, customMenuId: string, id: string, input: unknown): Promise<SaveReply> {
  const patch = patchSchema.safeParse(input);
  if (!patch.success || !Object.keys(patch.data).length) return { ok: false, error: "That change couldn't be read. Reload the page and try again." };
  return prisma.$transaction(async (tx) => {
    // Locking the menu keeps its last-changed time in step with the dishes a reader sees.
    await tx.$queryRaw`SELECT id FROM "CustomMenu" WHERE id = ${customMenuId} FOR UPDATE`;
    const dish = await tx.customMenuItem.findFirst({ where: { id, customMenuId }, include: { customMenu: { select: { style: true } } } });
    if (!dish) return { ok: false as const, error: "This dish is no longer on the menu. Reload the page." };
    const change = readDishChange(dishValues(dish), patch.data, dish.customMenu.style);
    if (!change.ok) return change;
    await tx.customMenuItem.update({ where: { id }, data: change.data });
    const updatedAt = new Date();
    await tx.customMenu.update({ where: { id: customMenuId }, data: { updatedAt } });
    return { ok: true as const, version: updatedAt.getTime() };
  });
}
