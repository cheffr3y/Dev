"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireActiveUser } from "@/lib/auth/session";
import { applyMenu } from "@/lib/proposals/menu-brief";
import { menuFoodFor } from "@/lib/proposals/proposal-data";
import { PROPOSAL_STAGES, proposalPlanSchema, readPlan, starterPlan } from "@/lib/proposals/proposal";

const idSchema = z.string().min(1).max(150);
const stale = "This proposal changed in another tab or by someone else. Reload to see the saved copy.";

function refresh(id?: string) {
  revalidatePath("/proposals");
  if (id) {
    revalidatePath(`/proposals/${id}`);
    revalidatePath(`/proposals/${id}/packet`);
    revalidatePath(`/proposals/${id}/brief`);
  }
}

export async function createProposal(formData: FormData) {
  await requireActiveUser("MANAGER");
  const d = z.object({
    title: z.string().trim().min(1, "Name the event.").max(200),
    date: z.string().max(20).optional(),
    venueId: z.string().max(150).optional(),
    customMenuId: z.string().max(150).optional(),
  }).parse({ title: formData.get("title"), date: formData.get("date") || undefined, venueId: formData.get("venueId") || undefined, customMenuId: formData.get("customMenuId") || undefined });
  const menu = await menuFoodFor(d.customMenuId ?? null);
  const created = await prisma.eventProposal.create({
    data: { title: d.title, date: d.date ? new Date(d.date) : null, venueId: d.venueId || null, customMenuId: menu?.id ?? null, plan: menu?.brief ? applyMenu(starterPlan(), menu.brief) : starterPlan() },
  });
  refresh();
  redirect(`/proposals/${created.id}`);
}

// "Propose this event" on a custom menu: open its proposal, or start one with the menu's name, date,
// venue, guests and price already in it.
export async function proposeMenu(formData: FormData) {
  await requireActiveUser("MANAGER");
  const id = idSchema.parse(formData.get("id"));
  const existing = await prisma.eventProposal.findFirst({ where: { customMenuId: id }, orderBy: { updatedAt: "desc" }, select: { id: true } });
  if (existing) redirect(`/proposals/${existing.id}`);
  const [source, menu] = await Promise.all([prisma.customMenu.findUniqueOrThrow({ where: { id }, include: { venue: { select: { id: true, parentId: true } } } }), menuFoodFor(id)]);
  const created = await prisma.eventProposal.create({
    data: { title: source.name, date: source.date, venueId: source.venue ? source.venue.parentId ?? source.venue.id : null, customMenuId: id, plan: menu?.brief ? applyMenu(starterPlan(), menu.brief) : starterPlan() },
  });
  refresh();
  redirect(`/proposals/${created.id}`);
}

const headerSchema = z.object({
  title: z.string().trim().min(1, "Name the event.").max(200),
  date: z.string().max(20),
  venueId: z.string().max(150),
  stage: z.enum(PROPOSAL_STAGES),
  customMenuId: z.string().max(150),
});

// Saves the whole proposal at once. `revision` guards against two tabs overwriting each other.
export async function saveProposal(id: string, revision: number, header: unknown, plan: unknown) {
  await requireActiveUser("MANAGER");
  idSchema.parse(id);
  z.number().int().min(0).parse(revision);
  const h = headerSchema.safeParse(header);
  if (!h.success) return { error: h.error.issues[0]?.message ?? "Check the header fields." };
  const p = proposalPlanSchema.safeParse(plan);
  if (!p.success) {
    const issue = p.error.issues[0];
    return { error: `Check ${issue?.path.join(" › ") || "the entries"}: ${issue?.message ?? "invalid value"}` };
  }
  if (h.data.venueId && !await prisma.venue.findUnique({ where: { id: h.data.venueId }, select: { id: true } })) return { error: "That property no longer exists." };
  if (h.data.customMenuId && !await prisma.customMenu.findUnique({ where: { id: h.data.customMenuId }, select: { id: true } })) return { error: "That custom menu no longer exists." };
  const updated = await prisma.eventProposal.updateMany({
    where: { id, revision },
    data: {
      title: h.data.title,
      date: h.data.date ? new Date(h.data.date) : null,
      venueId: h.data.venueId || null,
      stage: h.data.stage,
      customMenuId: h.data.customMenuId || null,
      plan: p.data,
      revision: { increment: 1 },
    },
  });
  if (!updated.count) return { error: stale, conflict: true };
  refresh(id);
  return { revision: revision + 1 };
}

export async function deleteProposal(formData: FormData) {
  await requireActiveUser("MANAGER");
  const id = idSchema.parse(formData.get("id"));
  await prisma.eventProposal.delete({ where: { id } });
  refresh();
  redirect("/proposals");
}

export async function duplicateProposal(formData: FormData) {
  await requireActiveUser("MANAGER");
  const id = idSchema.parse(formData.get("id"));
  const source = await prisma.eventProposal.findUniqueOrThrow({ where: { id } });
  const plan = readPlan(source.plan);
  // A copy is a fresh proposal: sign-offs and the post-event audit don't carry over.
  const fresh = {
    ...plan,
    signoffs: plan.signoffs.map(s => ({ ...s, status: "pending" as const, date: "", name: "" })),
    actualGuests: null, actualRevenue: null, actualCost: null, actualNps: null, varianceNotes: "", feedback: "", recommendation: "" as const, recommendationNotes: "",
  };
  const created = await prisma.eventProposal.create({
    data: { title: `${source.title} (copy)`.slice(0, 200), date: null, venueId: source.venueId, customMenuId: source.customMenuId, plan: fresh },
  });
  refresh();
  redirect(`/proposals/${created.id}`);
}

// Put the proposal on the calendar as an Event (headcount, rooms, linked menu). Only once it has a
// date and property; re-running opens the existing event instead of making a second one.
export async function createCalendarEvent(formData: FormData) {
  await requireActiveUser("MANAGER");
  const id = idSchema.parse(formData.get("id"));
  const proposal = await prisma.eventProposal.findUniqueOrThrow({ where: { id }, include: { event: { select: { id: true } } } });
  if (proposal.event) redirect(`/events/${proposal.event.id}`);
  if (!proposal.date || !proposal.venueId) throw new Error("Set the date and property before putting it on the calendar.");
  const plan = readPlan(proposal.plan);
  const roomIds = [...new Set(plan.segments.map(s => s.roomId).filter(Boolean))];
  const rooms = roomIds.length ? await prisma.venue.findMany({ where: { id: { in: roomIds } }, select: { id: true, name: true } }) : [];
  const roomNames = roomIds.map(r => rooms.find(x => x.id === r)?.name).filter(Boolean).join(", ");
  const event = await prisma.$transaction(async tx => {
    const created = await tx.event.create({
      data: {
        name: proposal.title, venueId: proposal.venueId!, date: proposal.date!, guestCount: Math.round(plan.headcount ?? 0),
        status: "PLANNED", location: roomNames || null, customMenuId: proposal.customMenuId,
        notes: `From the event proposal "${proposal.title}".`,
      },
    });
    await tx.eventProposal.update({ where: { id }, data: { eventId: created.id } });
    return created;
  });
  refresh(id);
  revalidatePath("/events");
  revalidatePath("/");
  redirect(`/events/${event.id}`);
}
