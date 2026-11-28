"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";

const createSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Valid email required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(["ADMIN", "MANAGER", "STAFF"]).default("STAFF"),
  homeVenueId: z.string().trim().optional(),
});

export async function createUser(formData: FormData) {
  await requireRole("ADMIN");
  const d = createSchema.parse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    role: formData.get("role") || "STAFF",
    homeVenueId: formData.get("homeVenueId") || undefined,
  });
  const existing = await prisma.user.findUnique({ where: { email: d.email.toLowerCase() } });
  if (existing) throw new Error("A user with that email already exists.");
  await prisma.user.create({
    data: {
      name: d.name,
      email: d.email.toLowerCase(),
      passwordHash: await bcrypt.hash(d.password, 10),
      role: d.role,
      homeVenueId: d.homeVenueId || null,
    },
  });
  revalidatePath("/admin/users");
}

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  role: z.enum(["ADMIN", "MANAGER", "STAFF"]),
  homeVenueId: z.string().trim().optional(),
  password: z.string().optional(),
});

export async function updateUser(formData: FormData) {
  await requireRole("ADMIN");
  const d = updateSchema.parse({
    id: formData.get("id"),
    name: formData.get("name"),
    role: formData.get("role"),
    homeVenueId: formData.get("homeVenueId") || undefined,
    password: formData.get("password") || undefined,
  });
  const data: Record<string, unknown> = {
    name: d.name,
    role: d.role,
    homeVenueId: d.homeVenueId || null,
  };
  if (d.password && d.password.length >= 6) {
    data.passwordHash = await bcrypt.hash(d.password, 10);
  }
  await prisma.user.update({ where: { id: d.id }, data });
  revalidatePath("/admin/users");
}

const backToUsers = (message: { notice?: string; error?: string }) =>
  redirect(`/admin/users?${new URLSearchParams(message as Record<string, string>)}`);

/** Deactivating keeps every record this person made; they are signed out on their next click. */
export async function deactivateUser(formData: FormData) {
  const me = await requireRole("ADMIN");
  const id = String(formData.get("id"));
  if (id === me.id) backToUsers({ error: "You cannot deactivate your own account." });
  const user = await prisma.user.update({ where: { id }, data: { deactivatedAt: new Date() }, select: { name: true } });
  revalidatePath("/admin/users");
  backToUsers({ notice: `${user.name} is deactivated and can no longer sign in. Their history is kept.` });
}

export async function reactivateUser(formData: FormData) {
  await requireRole("ADMIN");
  const id = String(formData.get("id"));
  const user = await prisma.user.update({ where: { id }, data: { deactivatedAt: null }, select: { name: true } });
  revalidatePath("/admin/users");
  backToUsers({ notice: `${user.name} can sign in again.` });
}

/** Only accounts with no recorded work can be deleted; the database protects everyone else's history. */
export async function deleteUser(formData: FormData) {
  const me = await requireRole("ADMIN");
  const id = String(formData.get("id"));
  if (id === me.id) backToUsers({ error: "You cannot delete your own account." });
  let name = "";
  try {
    name = (await prisma.user.delete({ where: { id }, select: { name: true } })).name;
  } catch (error) {
    // Restrict/foreign-key refusals mean this person has prep, production or audit history.
    const known = error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2003" || error.code === "P2014");
    const restrict = error instanceof Prisma.PrismaClientUnknownRequestError && /23001|23503|foreign key/i.test(error.message);
    if (!known && !restrict) throw error;
    const user = await prisma.user.findUnique({ where: { id }, select: { name: true } });
    backToUsers({ error: `${user?.name ?? "This person"} has recorded work (prep orders, production or audits), so they can't be deleted. Deactivate them instead — their history stays and they can no longer sign in.` });
  }
  revalidatePath("/admin/users");
  backToUsers({ notice: `${name} was deleted.` });
}
