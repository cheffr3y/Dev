"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setActiveVenue } from "@/lib/venues/venue-actions";

type Option = { id: string; name: string; parentName: string | null };

// "Default venue" picker in the top bar, left of search. It sets the venue shown on Schedule and Monthly tracker
// and filled in on new records. It never filters Today or the lists (Jeff, 2026-12-27).
export function VenueSwitcher({ venues, activeId }: { venues: Option[]; activeId: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(activeId ?? "");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (!venues.length) return null;
  return <label title="Used for Schedule, Monthly tracker and new records. Today shows every venue." className="flex min-w-0 items-center gap-2 text-[13px] text-on-brand">
    <span className="hidden whitespace-nowrap min-[1360px]:inline">Default venue</span>
    <select aria-label="Default venue" value={value} disabled={pending}
      className="min-h-11 w-[7.5rem] cursor-pointer truncate rounded-lg border border-transparent bg-brand-soft px-2.5 text-base text-white hover:border-data-light sm:w-auto sm:max-w-[11rem] lg:text-sm lg:max-xl:max-w-[8.5rem] [&>option]:bg-surface [&>option]:text-ink"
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
    {error && <span role="alert" className="text-white">{error}</span>}
  </label>;
}
