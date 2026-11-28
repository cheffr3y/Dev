import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";

import { resolveCurrentUser, type CurrentUser, type StoredUser } from "./current-user";

export type AppUser = CurrentUser;

// One database read per request, however many helpers ask for the user.
const loadUser = cache((id: string): Promise<StoredUser | null> => prisma.user.findUnique({
  where: { id },
  select: { id: true, name: true, email: true, role: true, homeVenueId: true, deactivatedAt: true },
}));

export async function getCurrentUser(): Promise<AppUser | null> {
  const session = await auth();
  return resolveCurrentUser(session?.user, loadUser);
}

/** Signed in with a cookie, but the account is gone or deactivated: clear the cookie, then log in again. */
export const SESSION_ENDED_PATH = "/session-ended";

async function redirectSignedOut(): Promise<never> {
  const session = await auth();
  redirect(session?.user ? SESSION_ENDED_PATH : "/login");
}

export async function requireUser(): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) return redirectSignedOut();
  return user;
}

const RANK: Record<AppUser["role"], number> = { STAFF: 1, MANAGER: 2, ADMIN: 3 };

export function hasRole(user: AppUser, min: AppUser["role"]): boolean {
  return RANK[user.role] >= RANK[min];
}

export async function requireRole(min: AppUser["role"]): Promise<AppUser> {
  const user = await requireUser();
  if (!hasRole(user, min)) redirect("/");
  return user;
}

/**
 * Kept for existing callers. {@link requireUser} and {@link requireRole} now
 * check the database themselves, so this is the same check.
 */
export async function requireActiveUser(min?: AppUser["role"]): Promise<AppUser> {
  return min ? requireRole(min) : requireUser();
}
