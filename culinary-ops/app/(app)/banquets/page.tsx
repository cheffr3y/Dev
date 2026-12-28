import { Drawer, DrawerButton } from "@/components/Drawer";
import { VenueOptions } from "@/components/VenueOptions";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues, getActiveVenue } from "@/lib/venues/venue";
import { isoDate, startOfUtcWeek, addDays, fmtWeekRange } from "@/lib/banquets/banquet-week";
import { Badge, Button, Card, EmptyState, Field, DateInput, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { createBanquet } from "./actions";
import { STATUS_COLOR } from "@/lib/banquets/event-status";
import { businessDate, chicagoToday, isUpcomingPlan } from "@/lib/prep/prep-dates";
import { guestLabel } from "@/lib/banquets/guest-count";

export default async function BanquetsPage() {
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const [venues, { active }, banquets] = await Promise.all([
    getVenues(),
    getActiveVenue(user.homeVenueId),
    prisma.banquet.findMany({
      include: { venue: true, _count: { select: { menuItems: true } } },
      orderBy: { date: "asc" },
    }),
  ]);

  // A dated plan stays upcoming through its whole day in Chicago, not until midnight UTC.
  const today = businessDate(chicagoToday());
  const upcoming = banquets.filter((b) => isUpcomingPlan(b.date));
  const past = banquets.filter((b) => !isUpcomingPlan(b.date));

  // The week the kitchen is currently in — the once-a-week print spot. Falls
  // forward to the next week that has events so the buttons always point at
  // something printable.
  const thisWeekStart = startOfUtcWeek(today);
  const printWeekStart =
    banquets.some((b) => b.date >= thisWeekStart && b.date < addDays(thisWeekStart, 7))
      ? thisWeekStart
      : upcoming.length > 0
        ? startOfUtcWeek(upcoming[0].date)
        : null;
  const printWeekCount = printWeekStart
    ? banquets.filter((b) => b.date >= printWeekStart && b.date < addDays(printWeekStart, 7)).length
    : 0;

  return (
    <div>
      <PageHeader title="Banquets" subtitle="Transcribe BEOs and scale every dish to the ordered count." action={canEdit && <DrawerButton drawer="new-banquet">+ New Banquet</DrawerButton>} />

      {printWeekStart && (
        <Card className="mb-5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-medium text-zinc-900">
                {printWeekStart.getTime() === thisWeekStart.getTime() ? "This week's prints" : "Next event week's prints"}
              </h2>
              <p className="text-sm text-zinc-500">
                {fmtWeekRange(printWeekStart)} · {printWeekCount} event{printWeekCount === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <LinkButton href={`/banquets/week/${isoDate(printWeekStart)}/shopping-list`}>Shopping list</LinkButton>
              <LinkButton href={`/banquets/week/${isoDate(printWeekStart)}/combined-prep`}>Combined prep</LinkButton>
              <LinkButton href={`/banquets/week/${isoDate(printWeekStart)}/packet`}>Cook packet</LinkButton>
              <Link href={`/banquets/week/${isoDate(printWeekStart)}`} className="text-sm text-action hover:underline">
                Full week prep
              </Link>
            </div>
          </div>
        </Card>
      )}

      {canEdit && (
        <Drawer id="new-banquet" title="New banquet from a BEO">
            {/* Just enough to file the BEO — name + date. The rest (guests, service
                window, contact, setup, instructions) lives on the banquet itself
                and is filled in on the next screen straight from the sheet. */}
            <form action={createBanquet} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                <Field label="Event name">
                  <Input name="name" required placeholder="Miller Wedding" />
                </Field>
                <Field label="Date">
                  <DateInput name="date" required />
                </Field>
                <Field label="Venue">
                  <Select name="venueId" defaultValue={active?.id ?? venues[0]?.id}>
                    <VenueOptions venues={venues} />
                  </Select>
                </Field>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-500">Everything else off the BEO is filled in on the next screen.</p>
                <Button type="submit">Create & add food lines →</Button>
              </div>
            </form>
        </Drawer>
      )}

      {upcoming.length === 0 ? (
        <>
          <h2 className="mb-3 text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold">Upcoming</h2>
          <EmptyState title="No upcoming banquets" hint={canEdit ? "Transcribe a BEO to get started." : undefined} />
        </>
      ) : (
        <DaySections heading="Upcoming" banquets={upcoming} />
      )}

      {/* Past banquets fold away (Jeff, 2026-11-29); nothing about them changes. */}
      {past.length > 0 && <details className="mt-10">
        <summary className="cursor-pointer text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold">Past banquets ({past.length})</summary>
        <DaySections heading="Past" banquets={[...past].reverse()} className="mt-3" />
      </details>}
    </div>
  );
}

type BanquetListItem = Parameters<typeof BanquetCard>[0]["banquet"];

function fmtWeekStart(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// Group a banquet list by calendar date (UTC, matching how dates are stored)
// so a chef sees the whole day at once. When a date holds more than one event,
// surface a "Day prep" link to the combined make-once rollup.
function DaySections({ heading, banquets, className }: { heading: string; banquets: BanquetListItem[]; className?: string }) {
  const groups = new Map<string, BanquetListItem[]>();
  for (const b of banquets) {
    const key = b.date.toISOString().slice(0, 10);
    const arr = groups.get(key) ?? [];
    arr.push(b);
    groups.set(key, arr);
  }

  return (
    <div className={className}>
      <h2 className="mb-3 text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold">{heading}</h2>
      <div className="space-y-6">
        {[...groups.entries()].map(([key, group]) => {
          const date = group[0].date;
          return (
            <section key={key}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium text-zinc-700">
                  {date.toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                  {group.length > 1 && <span className="ml-2 text-xs font-normal text-zinc-500">{group.length} events</span>}
                </h3>
                <div className="flex items-center gap-3">
                  <Link href={`/banquets/week/${isoDate(startOfUtcWeek(date))}`} className="text-xs font-medium text-action hover:underline">
                    Week prep - {fmtWeekStart(startOfUtcWeek(date))}
                  </Link>
                  {group.length > 1 && (
                    <Link href={`/banquets/day/${key}`} className="text-xs font-medium text-action hover:underline">
                      Day prep →
                    </Link>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {group.map((b) => (
                  <BanquetCard key={b.id} banquet={b} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function BanquetCard({
  banquet,
}: {
  banquet: {
    id: string;
    name: string;
    date: Date;
    guestCount: number;
    status: string;
    timeLabel: string | null;
    venue: { code: string; name: string };
    _count: { menuItems: number };
  };
}) {
  return (
    <Link href={`/banquets/${banquet.id}`}>
      <Card className="p-4 transition-shadow hover:shadow-md">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-medium text-zinc-900">{banquet.name}</h3>
            <p className="text-sm text-zinc-500">
              {banquet.venue.name} · {guestLabel(banquet.guestCount)} · {banquet._count.menuItems} dishes
            </p>
          </div>
          <Badge color={STATUS_COLOR[banquet.status]}>{banquet.status.toLowerCase()}</Badge>
        </div>
        <p className="mt-2 text-sm font-medium text-zinc-700">
          {banquet.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}
          {banquet.timeLabel ? ` · ${banquet.timeLabel}` : ""}
        </p>
      </Card>
    </Link>
  );
}
