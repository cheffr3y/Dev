"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setActiveVenue } from "@/lib/venues/venue-actions";

type Option = { id: string; name: string; parentName: string | null };

// "Default venue" picker in the app header. It sets the venue shown on Schedule and Monthly Tracker
// and filled in on new records. It never filters Today or the lists (Jeff, 2026-12-27).
export function VenueSwitcher({ venues, activeId }: { venues: Option[]; activeId: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(activeId ?? "");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (!venues.length) return null;
  return <label title="Used for Schedule, Monthly Tracker and new records. Today shows every venue." className="flex min-w-0 items-center gap-2 text-xs text-zinc-500">
    <span className="hidden whitespace-nowrap lg:inline">Default venue</span>
    <select aria-label="Default venue" value={value} disabled={pending}
      className="w-[7.5rem] truncate rounded-md border border-hairline bg-canvas px-2 py-1.5 text-base font-medium text-ink sm:w-auto sm:max-w-[11rem] md:text-sm"
      onChange={event => {
        const next = event.target.value, previous = value;
        setValue(next); setError("");
        start(async () => {
          const result = await setActiveVenue(next);
          if (!result.ok) { setValue(previous); setError(result.error); return; }
          router.refresh();
        });
      }}>
      {venues.map(venue => <option key={venue.id} value={venue.id}>{venue.parentName ? `${venue.parentName} › ${venue.name}` : venue.name}</option>)}
    </select>
    {error && <span role="alert" className="text-watch-700">{error}</span>}
  </label>;
}
