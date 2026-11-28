export type AppRole = "ADMIN" | "MANAGER" | "STAFF";
export type CurrentUser = { id: string; name: string; email: string; role: AppRole; homeVenueId: string | null };
type SessionUser = { id?: string | null } | null | undefined;

/**
 * The login cookie (JWT) only proves who signed in. Role, home venue and whether
 * the account still exists always come from the database, so a demoted or
 * removed user loses access on their next request, not when the cookie expires.
 */
export async function resolveCurrentUser(sessionUser: SessionUser, load: (id: string) => Promise<CurrentUser | null>): Promise<CurrentUser | null> {
  if (!sessionUser?.id) return null;
  return load(sessionUser.id);
}
