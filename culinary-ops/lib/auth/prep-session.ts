import { redirect } from "next/navigation";
import { getCurrentUser, hasRole, requireUser, type AppUser } from "./session";

// Prep permissions use current database assignments (getCurrentUser reads them).
export async function getPrepUser(): Promise<AppUser | null> {
  return getCurrentUser();
}
export async function requirePrepUser(min?: AppUser["role"]) {
  const user = await getPrepUser();
  if (!user) return requireUser();
  if (min && !hasRole(user, min)) redirect("/prep-orders");
  return user;
}
