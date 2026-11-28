import { signOut } from "@/auth";

// A signed-in cookie whose account was removed lands here: clear it, then log in again.
// Without this, /login (which redirects signed-in cookies away) and the app would loop.
export async function GET() {
  await signOut({ redirectTo: "/login" });
}
