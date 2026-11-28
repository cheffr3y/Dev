"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { ACTIVE_VENUE_COOKIE, getVenues } from "./venue";

/** Remember which venue this person is working at. Pages that are venue-scoped read it. */
export async function setActiveVenue(venueId: string) {
  await requireUser();
  const venues = await getVenues();
  if (!venues.some(venue => venue.id === venueId)) return { ok: false as const, error: "That venue is not available." };
  const store = await cookies();
  store.set(ACTIVE_VENUE_COOKIE, venueId, { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  return { ok: true as const };
}
