"use server";

import { standardLocationText } from "@/lib/venues/venue-directory";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";

const eventSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  venueId: z.string().min(1),
  date: z.string().min(1, "Date is required"),
  guestCount: z.coerce.number().int().min(0).default(0),
  status: z.enum(["PLANNED", "CONFIRMED", "COMPLETED", "CANCELLED"]).default("PLANNED"),
  location: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

function parseEvent(formData: FormData) {
  const d = eventSchema.parse({
    name: formData.get("name"),
    venueId: formData.get("venueId"),
    date: formData.get("date"),
    guestCount: formData.get("guestCount") || 0,
    status: formData.get("status") || "PLANNED",
    location: formData.get("location") || undefined,
    notes: formData.get("notes") || undefined,
  });
  return {
    name: d.name,
    venueId: d.venueId,
    date: new Date(d.date),
    guestCount: d.guestCount,
    status: d.status,
    location: standardLocationText(d.location),
    notes: d.notes || null,
  };
}

export async function createEvent(formData: FormData) {
  await requireRole("MANAGER");
  const event = await prisma.event.create({ data: parseEvent(formData) });
  revalidatePath("/");
  revalidatePath("/events");
  redirect(`/events/${event.id}`);
}

export async function updateEvent(formData: FormData) {
  await requireRole("MANAGER");
  const id = String(formData.get("id"));
  await prisma.event.update({ where: { id }, data: parseEvent(formData) });
  revalidatePath("/");
  revalidatePath(`/events/${id}`);
}

export async function deleteEvent(formData: FormData) {
  await requireRole("MANAGER");
  const id = String(formData.get("id"));
  await prisma.event.delete({ where: { id } });
  revalidatePath("/");
  revalidatePath("/events");
  redirect("/events");
}

// Roadmap 4.4 (Jeff, 2026-11-29): an Event is a calendar entry. Its food lives in one linked Banquet
// or Custom Menu; event menus are no longer edited here (old ones moved to linked Custom Menus).
const linkSchema = z.object({ eventId: z.string().min(1).max(150), plan: z.string().max(200) });

export async function linkEventPlan(formData: FormData) {
  await requireRole("MANAGER");
  const { eventId, plan } = linkSchema.parse({ eventId: formData.get("eventId"), plan: formData.get("plan") ?? "" });
  const [kind, id] = plan.split(":");
  let data: { banquetId: string | null; customMenuId: string | null } = { banquetId: null, customMenuId: null };
  if (kind === "banquet" && id) {
    if (!await prisma.banquet.findUnique({ where: { id }, select: { id: true } })) throw new Error("That banquet no longer exists.");
    data = { banquetId: id, customMenuId: null };
  } else if (kind === "custom" && id) {
    if (!await prisma.customMenu.findUnique({ where: { id }, select: { id: true } })) throw new Error("That custom menu no longer exists.");
    data = { banquetId: null, customMenuId: id };
  } else if (plan) throw new Error("Choose a banquet or custom menu.");
  await prisma.event.update({ where: { id: eventId }, data });
  revalidatePath("/");
  revalidatePath("/events");
  revalidatePath(`/events/${eventId}`);
}

// Start a Custom Menu from the event's date, venue and headcount, link it, and open it to add dishes.
export async function createEventCustomMenu(formData: FormData) {
  await requireRole("MANAGER");
  const eventId = z.string().min(1).max(150).parse(formData.get("eventId"));
  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  const menu = await prisma.$transaction(async (tx) => {
    const created = await tx.customMenu.create({ data: { name: event.name.slice(0, 200), date: event.date, venueId: event.venueId, guestCount: event.guestCount, status: "DRAFT", notes: `Menu for the event "${event.name}".` } });
    await tx.event.update({ where: { id: event.id }, data: { customMenuId: created.id, banquetId: null } });
    return created;
  });
  revalidatePath("/events");
  revalidatePath(`/events/${eventId}`);
  redirect(`/custom-menus/${menu.id}`);
}
