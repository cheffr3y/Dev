import { LocationInput } from "@/components/LocationInput";
import { VenueOptions } from "@/components/VenueOptions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues } from "@/lib/venues/venue";
import { addDays } from "@/lib/banquets/banquet-week";
import { Button, Card, CardHeader, Field, DateInput, Input, PageHeader, Select, StatCard, Textarea } from "@/components/ui";
import { createEventCustomMenu, deleteEvent, linkEventPlan, updateEvent } from "../actions";
import { EVENT_STATUSES as STATUSES, statusLabel } from "@/lib/banquets/event-status";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";

// Roadmap 4.4 (Jeff, 2026-11-29): an Event is a calendar entry (date, headcount, location, notes).
// Its food lives in one linked Banquet or Custom Menu, where costing, packets and Production pick it up.
const dateLabel = (date: Date | null) => date ? date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "No date";

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const event = await prisma.event.findUnique({
    where: { id },
    include: {
      venue: true,
      banquet: { select: { id: true, name: true, date: true, guestCount: true, _count: { select: { menuItems: true } } } },
      customMenu: { select: { id: true, name: true, date: true, guestCount: true, _count: { select: { items: true } } } },
      _count: { select: { menuItems: true } },
    },
  });
  if (!event) notFound();

  // Plans to link: a month either side of the event, undated custom menus, and whatever is linked now.
  const from = addDays(event.date, -30), to = addDays(event.date, 31);
  const [venues, banquets, customMenus] = await Promise.all([
    canEdit ? getVenues() : Promise.resolve([]),
    canEdit ? prisma.banquet.findMany({ where: { OR: [{ date: { gte: from, lt: to } }, ...(event.banquetId ? [{ id: event.banquetId }] : [])] }, select: { id: true, name: true, date: true }, orderBy: [{ date: "asc" }, { name: "asc" }], take: 200 }) : Promise.resolve([]),
    canEdit ? prisma.customMenu.findMany({ where: { OR: [{ date: { gte: from, lt: to } }, { date: null }, ...(event.customMenuId ? [{ id: event.customMenuId }] : [])], status: { not: "ARCHIVED" } }, select: { id: true, name: true, date: true }, orderBy: [{ date: "asc" }, { name: "asc" }], take: 200 }) : Promise.resolve([]),
  ]);

  const linked = event.banquet
    ? { kind: "Banquet", href: `/banquets/${event.banquet.id}`, packetHref: `/banquets/${event.banquet.id}/packet`, name: event.banquet.name, date: event.banquet.date, guests: event.banquet.guestCount, dishes: event.banquet._count.menuItems }
    : event.customMenu
      ? { kind: "Custom menu", href: `/custom-menus/${event.customMenu.id}`, packetHref: `/custom-menus/${event.customMenu.id}/packet`, name: event.customMenu.name, date: event.customMenu.date, guests: event.customMenu.guestCount, dishes: event.customMenu._count.items }
      : null;
  const current = event.banquetId ? `banquet:${event.banquetId}` : event.customMenuId ? `custom:${event.customMenuId}` : "";
  const moved = event._count.menuItems > 0 && event.customMenuId === `event-${event.id}`;

  return (
    <div>
      <div className="mb-4">
        <Link href="/events" className="text-sm text-action hover:underline">← Events</Link>
      </div>
      <PageHeader
        title={event.name}
        context={[event.venue.name, event.location, dateLabel(event.date), statusLabel(event.status)]}
        action={linked ? <Link href={linked.href} className="inline-flex min-h-10 items-center rounded-md bg-primary px-3 text-sm font-medium text-white hover:bg-primary/90">Open {linked.kind.toLowerCase()} →</Link> : undefined}
        more={linked ? [{ label: "Print packet", href: linked.packetHref }] : undefined}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Date" value={event.date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
          sub={event.date.toLocaleDateString("en-US", { weekday: "long", year: "numeric", timeZone: "UTC" })} />
        <StatCard label="Guests" value={event.guestCount > 0 ? event.guestCount : "—"} sub={event.guestCount > 0 ? undefined : "guests not entered"} />
        <StatCard label="Menu" value={linked ? linked.kind : "Not linked"} sub={linked ? linked.name : "Link a banquet or custom menu below"} />
      </div>

      {event.notes && <Card className="mt-4 bg-watch-50 p-4"><p className="whitespace-pre-line text-sm text-watch-900">{event.notes}</p></Card>}

      <Card className="mt-6" aria-label="Linked menu">
        <CardHeader><h2>Menu</h2></CardHeader>
        <div className="space-y-3 p-4 text-sm">
          {linked ? <>
            <p><span className="font-medium">{linked.kind}:</span>{" "}
              <Link href={linked.href} className="text-action underline">{linked.name}</Link>{" "}
              <span className="text-zinc-500">· {dateLabel(linked.date)} · {linked.dishes} {linked.dishes === 1 ? "dish" : "dishes"}</span></p>
            <p className="flex flex-wrap gap-4"><Link href={linked.href} className="text-action underline">Open {linked.kind.toLowerCase()} → costing and dishes</Link><Link href={linked.packetHref} className="text-action underline">Print packet</Link></p>
            {event.guestCount > 0 && linked.guests > 0 && linked.guests !== event.guestCount && <p role="status" className="text-watch-800">This event says {event.guestCount} guests; the {linked.kind.toLowerCase()} says {linked.guests}. Update whichever is out of date.</p>}
            {moved && <p className="text-xs text-zinc-500">This event&apos;s menu was moved to this custom menu on Nov 29, 2026, with the same dishes and amounts.</p>}
          </> : <p className="text-zinc-600">No menu linked. The food for an event lives in a Banquet or Custom Menu, which handles costing, packets and Production.</p>}

          {canEdit && <div className="flex flex-wrap items-end gap-3 border-t border-hairline pt-3">
            <form action={linkEventPlan} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="eventId" value={event.id} />
              <Field label="Linked menu">
                <Select name="plan" aria-label="Linked menu" defaultValue={current}>
                  <option value="">None</option>
                  {banquets.length > 0 && <optgroup label="Banquets">{banquets.map(b => <option key={b.id} value={`banquet:${b.id}`}>{b.name} · {dateLabel(b.date)}</option>)}</optgroup>}
                  {customMenus.length > 0 && <optgroup label="Custom menus">{customMenus.map(m => <option key={m.id} value={`custom:${m.id}`}>{m.name} · {dateLabel(m.date)}</option>)}</optgroup>}
                </Select>
              </Field>
              <Button type="submit" variant="secondary">Save link</Button>
            </form>
            {!linked && <form action={createEventCustomMenu}>
              <input type="hidden" name="eventId" value={event.id} />
              <Button type="submit">Start a custom menu for this event →</Button>
            </form>}
          </div>}
        </div>
      </Card>

      {canEdit && (
        <Card className="mt-6">
          <CardHeader>Edit event</CardHeader>
          <form action={updateEvent} className="space-y-3 p-4">
            <input type="hidden" name="id" value={event.id} />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Field label="Name"><Input name="name" required defaultValue={event.name} /></Field>
              <Field label="Venue">
                <Select name="venueId" defaultValue={event.venueId}><VenueOptions venues={venues} current={event.venue} /></Select>
              </Field>
              <Field label="Date"><DateInput name="date" required defaultValue={event.date.toISOString().slice(0, 10)} /></Field>
              <Field label="Guest count"><Input name="guestCount" type="number" min="0" defaultValue={event.guestCount} /></Field>
              <Field label="Status">
                <Select name="status" defaultValue={event.status}>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
              </Field>
              <Field label="Location"><LocationInput name="location" defaultValue={event.location ?? ""} /></Field>
            </div>
            <Field label="Notes"><Textarea name="notes" defaultValue={event.notes ?? ""} /></Field>
            <Button type="submit">Save changes</Button>
          </form>
          <div className="border-t border-zinc-100 p-4">
            <form action={deleteEvent}>
              <input type="hidden" name="id" value={event.id} />
              <ConfirmSubmitButton variant="danger" message={`Delete the event ${event.name}? Its linked banquet or custom menu is kept. This can't be undone.`}>
                Delete event
              </ConfirmSubmitButton>
            </form>
          </div>
        </Card>
      )}
    </div>
  );
}
