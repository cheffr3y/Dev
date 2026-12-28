"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

type Reply = { error: string };
const OK: Reply = { error: "" };
const eventKey = z.string().regex(/^(banquet|custom-menu|festival):[\w-]{1,100}$/), id = z.string().min(1).max(100);

/** Prep finished, or not, for one recipe at one event. Anyone in the kitchen can mark it. */
export async function setPrepDone(event: string, recipe: string, done: boolean): Promise<Reply> {
  const user = await requireUser();
  const key = { eventKey: eventKey.parse(event), recipeId: id.parse(recipe) };
  if (z.boolean().parse(done)) {
    if (!await prisma.recipe.findUnique({ where: { id: key.recipeId }, select: { id: true } })) return { error: "This recipe was deleted." };
    await prisma.eventPrepDone.upsert({ where: { eventKey_recipeId: key }, create: { ...key, userId: user.id, userName: user.name ?? null }, update: {} });
  } else await prisma.eventPrepDone.deleteMany({ where: key });
  revalidatePath("/production"); revalidatePath("/");
  return OK;
}

const stepsSchema = z.array(z.object({
  label: z.string().trim().min(1, "Say what each step is.").max(120),
  kind: z.enum(["HANDS_ON", "WAITING"]),
  minutes: z.number({ error: "Give each step a time." }).int().min(1, "Give each step a time longer than zero.").max(60 * 24 * 60, "A step can’t be longer than 60 days."),
})).max(20, "Use 20 steps or fewer.");

/** Replaces a recipe's time steps with the ones a person entered or checked. None means no time set. */
export async function saveTimeSteps(recipe: string, steps: { label: string; kind: string; minutes: number | null }[]): Promise<Reply> {
  await requireRole("MANAGER");
  const recipeId = id.parse(recipe), parsed = stepsSchema.safeParse(steps);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!await prisma.recipe.findUnique({ where: { id: recipeId }, select: { id: true } })) return { error: "This recipe was deleted." };
  await prisma.$transaction([
    prisma.recipeTimeStep.deleteMany({ where: { recipeId } }),
    prisma.recipeTimeStep.createMany({ data: parsed.data.map((step, sortOrder) => ({ ...step, recipeId, sortOrder })) }),
  ]);
  revalidatePath("/production"); revalidatePath("/");
  return OK;
}

/** When food goes out. Prep times count back from it; the time printed on the event doesn't change. */
export async function saveServiceClock(event: string, clock: string): Promise<Reply> {
  await requireRole("MANAGER");
  const [kind, recordId] = eventKey.parse(event).split(":");
  const value = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).safeParse(clock);
  if (!value.success) return { error: "Enter a time, like 5:00 PM." };
  const where = { id: recordId }, data = { serviceClock: value.data };
  const { count } = kind === "banquet" ? await prisma.banquet.updateMany({ where, data }) : kind === "festival" ? await prisma.festival.updateMany({ where, data }) : await prisma.customMenu.updateMany({ where, data });
  if (!count) return { error: "This event was deleted." };
  revalidatePath("/production"); revalidatePath("/");
  return OK;
}
