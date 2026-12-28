import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { Badge, Button, PageHeader } from "@/components/ui";
import { loadProposal, menuFoods, roomChoices } from "@/lib/proposals/proposal-data";
import { STAGE_COLOR, STAGE_LABEL, stageOf } from "@/lib/proposals/proposal";
import { createCalendarEvent, deleteProposal, duplicateProposal } from "../actions";
import { ProposalEditor } from "./ProposalEditor";

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const loaded = await loadProposal(id);
  if (!loaded) notFound();
  const { proposal, plan } = loaded;
  const canEdit = hasRole(user, "MANAGER");

  const [rooms, menus] = await Promise.all([
    roomChoices(),
    prisma.customMenu.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true, name: true, date: true }, orderBy: [{ date: "desc" }, { name: "asc" }], take: 200 }),
  ]);
  // Include the linked menu even if it's archived, so the picker shows what's saved.
  if (proposal.customMenu && !menus.some(m => m.id === proposal.customMenu!.id)) menus.unshift({ id: proposal.customMenu.id, name: proposal.customMenu.name, date: null });
  // Food cost per guest for every menu in the picker, so switching menus updates the numbers live.
  const menuFoodById = await menuFoods(menus.map(m => m.id));

  const stage = stageOf(proposal.stage);
  const eventLink = proposal.event
    ? <Link href={`/events/${proposal.event.id}`} className="text-sm text-action hover:underline">On the calendar</Link>
    : canEdit && proposal.date && proposal.venueId
      ? <form action={createCalendarEvent}><input type="hidden" name="id" value={id} /><button type="submit" className="text-sm text-action hover:underline">Put on the calendar</button></form>
      : null;

  return (
    <div>
      <Link href="/proposals" className="mb-4 inline-block text-sm text-action hover:underline">Back to event proposals</Link>
      <PageHeader
        title={proposal.title}
        context={[proposal.date?.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) ?? "No date yet", proposal.venue?.name]}
        action={<Badge color={STAGE_COLOR[stage]}>{STAGE_LABEL[stage]}</Badge>}
      />
      <ProposalEditor
        id={id}
        initialRevision={proposal.revision}
        initialHeader={{ title: proposal.title, date: proposal.date ? proposal.date.toISOString().slice(0, 10) : "", venueId: proposal.venueId ?? "", stage, customMenuId: proposal.customMenuId ?? "" }}
        initialPlan={plan}
        venues={rooms.filter(r => !r.isRoom).map(r => ({ id: r.id, label: r.label, code: r.code }))}
        rooms={rooms.map(r => ({ id: r.id, label: r.label }))}
        menus={menus.map(m => ({ id: m.id, label: m.date ? `${m.name}, ${m.date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : m.name }))}
        menuFoodById={menuFoodById}
        canEdit={canEdit}
        eventLink={eventLink}
      />
      {canEdit && <div className="no-print mt-8 flex flex-wrap gap-3 border-t border-hairline pt-4">
        <form action={duplicateProposal}><input type="hidden" name="id" value={id} /><Button type="submit" variant="secondary">Duplicate for next year</Button></form>
        <form action={deleteProposal}><input type="hidden" name="id" value={id} /><ConfirmSubmitButton variant="danger" message={`Delete the proposal "${proposal.title}"? This can't be undone.`}>Delete proposal</ConfirmSubmitButton></form>
      </div>}
    </div>
  );
}
