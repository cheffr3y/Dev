export type AppRole = "ADMIN" | "MANAGER" | "STAFF";
export type CurrentUser = { id: string; name: string; email: string; role: AppRole; homeVenueId: string | null };
type SessionUser = { id?: string | null } | null | undefined;
export type StoredUser = CurrentUser & { deactivatedAt?: Date | null };

/**
 * The login cookie (JWT) only proves who signed in. Role, home venue and whether
 * the account still exists always come from the database, so a demoted or
 * removed or deactivated user loses access on their next request, not when the
 * cookie expires.
 */
export async function resolveCurrentUser(sessionUser: SessionUser, load: (id: string) => Promise<StoredUser | null>): Promise<CurrentUser | null> {
  if (!sessionUser?.id) return null;
  const stored = await load(sessionUser.id);
  // A deactivated account is treated exactly like a removed one.
  if (!stored || stored.deactivatedAt) return null;
  return { id: stored.id, name: stored.name, email: stored.email, role: stored.role, homeVenueId: stored.homeVenueId };
}
