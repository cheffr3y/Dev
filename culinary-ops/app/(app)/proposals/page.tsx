import { Drawer, DrawerButton } from "@/components/Drawer";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues, getActiveVenue } from "@/lib/venues/venue";
import { VenueOptions } from "@/components/VenueOptions";
import { Badge, Button, Card, EmptyState, Field, DateInput, Input, PageHeader, Select } from "@/components/ui";
import { readPlan, STAGE_COLOR, STAGE_LABEL, stageOf } from "@/lib/proposals/proposal";
import { buildProposalNumbers } from "@/lib/proposals/proposal-math";
import { money, pct } from "@/lib/recipes/costing";
import { isUpcomingPlan } from "@/lib/prep/prep-dates";
import { createProposal } from "./actions";

export default async function ProposalsPage() {
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const [venues, { active }, proposals, menus] = await Promise.all([
    getVenues(),
    getActiveVenue(user.homeVenueId),
    prisma.eventProposal.findMany({ include: { venue: { select: { name: true } } }, orderBy: [{ date: "asc" }, { createdAt: "desc" }] }),
    prisma.customMenu.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true, name: true }, orderBy: [{ updatedAt: "desc" }], take: 200 }),
  ]);
  const open = proposals.filter(p => !p.date || isUpcomingPlan(p.date));
  const past = proposals.filter(p => p.date && !isUpcomingPlan(p.date));

  return (
    <div>
      <PageHeader title="Event Proposals" subtitle="One page for leadership: what the event is, the menu and what it makes. Cooks work from the Custom Menu; the full 12-section decision pack is there when a gate review needs it." action={canEdit && <DrawerButton drawer="new-proposal">+ New Proposal</DrawerButton>} />

      {canEdit && (
        <Drawer id="new-proposal" title="New proposal">
            <form action={createProposal} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Event name"><Input name="title" required maxLength={200} placeholder="Sweethearts Supper Club" /></Field>
                <Field label="Date"><DateInput name="date" /></Field>
                <Field label="Property">
                  <Select name="venueId" defaultValue={active?.id ?? ""}>
                    <option value="">Choose later</option>
                    <VenueOptions venues={venues} />
                  </Select>
                </Field>
                <Field label="Menu">
                  <Select name="customMenuId" defaultValue="">
                    <option value="">Attach later</option>
                    {menus.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                </Field>
              </div>
              <p className="text-xs text-zinc-500">Attach a Custom Menu and its guests, ticket price and food cost come with it. Costs you don&apos;t have print as still to come, never as $0.</p>
              <Button type="submit">Start proposal →</Button>
            </form>
        </Drawer>
      )}

      {open.length === 0 ? <EmptyState title="No proposals yet" hint={canEdit ? "Start one with + New Proposal." : undefined} /> : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{open.map(p => <ProposalCard key={p.id} p={p} />)}</div>
      )}
      {past.length > 0 && (
        <details className="mt-10">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.02em] text-zinc-600">Past proposals ({past.length})</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">{past.map(p => <ProposalCard key={p.id} p={p} />)}</div>
        </details>
      )}
    </div>
  );
}

function ProposalCard({ p }: { p: { id: string; title: string; date: Date | null; stage: string; plan: unknown; venue: { name: string } | null } }) {
  const plan = readPlan(p.plan);
  // Food from a linked menu isn't loaded on the list; the card shows the typed lines only.
  const n = buildProposalNumbers(plan, null);
  const stage = stageOf(p.stage);
  return (
    <Link href={`/proposals/${p.id}`}>
      <Card className="p-4 transition-shadow hover:shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-medium text-zinc-900">{p.title}</h3>
            <p className="text-sm text-zinc-500">
              {[p.date ? p.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "No date", p.venue?.name, plan.headcount ? `${plan.headcount} guests` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Badge color={STAGE_COLOR[stage]}>{STAGE_LABEL[stage]}</Badge>
        </div>
        {n.gross > 0 && <p className="mt-2 text-sm text-zinc-700">Projected gross {money(n.gross, 0)} · {pct(n.guaranteedPct)} pre-sold</p>}
      </Card>
    </Link>
  );
}
