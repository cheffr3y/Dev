import { sentenceCase } from "@/lib/format/sentence-case";
import { Drawer, DrawerButton } from "@/components/Drawer";
import { LocationInput } from "@/components/LocationInput";
import { VenueOptions } from "@/components/VenueOptions";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues, getActiveVenue } from "@/lib/venues/venue";
import { Badge, Button, Card, EmptyState, Field, DateInput, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { createEvent } from "./actions";
import { STATUS_COLOR, EVENT_STATUSES as STATUSES, statusLabel } from "@/lib/banquets/event-status";
import { isUpcomingPlan } from "@/lib/prep/prep-dates";

export default async function EventsPage() {
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const [venues, { active }, events] = await Promise.all([
    getVenues(),
    getActiveVenue(user.homeVenueId),
    prisma.event.findMany({
      include: { venue: true, banquet: { select: { name: true } }, customMenu: { select: { name: true } } },
      orderBy: { date: "asc" },
    }),
  ]);

  const upcoming = events.filter((e) => isUpcomingPlan(e.date));
  const past = events.filter((e) => !isUpcomingPlan(e.date));

  return (
    <div>
      <PageHeader title="Events" subtitle="The calendar: date, headcount and notes. Each event's food lives in a linked banquet or custom menu." action={canEdit && <DrawerButton drawer="new-event">New event</DrawerButton>} />

      {canEdit && (
        <Drawer id="new-event" title="New event">
            <form action={createEvent} className="space-y-3">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <Field label="Event name">
                  <Input name="name" required placeholder="Charity Gala" />
                </Field>
                <Field label="Venue">
                  <Select name="venueId" defaultValue={active?.id ?? venues[0]?.id}>
                    <VenueOptions venues={venues} />
                  </Select>
                </Field>
                <Field label="Date">
                  <DateInput name="date" required />
                </Field>
                <Field label="Guest count">
                  <Input name="guestCount" type="number" min="0" defaultValue={0} />
                </Field>
                <Field label="Status">
                  <Select name="status" defaultValue="PLANNED">
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusLabel(s)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Location">
                  <LocationInput name="location" placeholder="Ballroom / offsite" />
                </Field>
              </div>
              <Field label="Notes">
                <Textarea name="notes" placeholder="Dietary restrictions, service style, timing…" />
              </Field>
              <Button type="submit">Create & build menu</Button>
            </form>
        </Drawer>
      )}

      <h2 className="mb-3 text-lg font-semibold tracking-[-0.02em]">Upcoming</h2>
      {upcoming.length === 0 ? (
        <EmptyState title="No upcoming events" />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {upcoming.map((e) => (
            <EventCard key={e.id} event={e} />
          ))}
        </div>
      )}

      {past.length > 0 && (
        <details className="mt-10">
          <summary className="cursor-pointer text-lg font-semibold tracking-[-0.02em]">Past events ({past.length})</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {past.map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function EventCard({
  event,
}: {
  event: {
    id: string;
    name: string;
    date: Date;
    guestCount: number;
    status: string;
    venue: { code: string; name: string };
    banquet: { name: string } | null;
    customMenu: { name: string } | null;
  };
}) {
  return (
    <Link href={`/events/${event.id}`}>
      <Card className="p-4 transition-shadow hover:shadow-md">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-medium text-zinc-900">{event.name}</h3>
            <p className="text-sm text-zinc-500">
              {event.venue.name}, {event.guestCount} guests, {event.banquet ? `Banquet: ${event.banquet.name}` : event.customMenu ? `Custom menu: ${event.customMenu.name}` : "No menu linked"}
            </p>
          </div>
          <Badge color={STATUS_COLOR[event.status]}>{sentenceCase(event.status)}</Badge>
        </div>
        <p className="mt-2 text-sm font-medium text-zinc-700">
          {event.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}
        </p>
      </Card>
    </Link>
  );
}
