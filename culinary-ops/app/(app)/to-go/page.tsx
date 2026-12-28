import { sentenceCase } from "@/lib/format/sentence-case";
import { Drawer, DrawerButton } from "@/components/Drawer";
import { getVenues } from "@/lib/venues/venue";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { ToGoHeaderForm } from "./ToGoForms";

export default async function ToGoPage() {
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const [rollups, venues] = await Promise.all([
    prisma.toGoRollup.findMany({ include: { venue: true, _count: { select: { items: true } } }, orderBy: { updatedAt: "desc" } }),
    getVenues(),
  ]);
  return <div><PageHeader title="HMR rollouts" subtitle="Home meal replacement. Monthly and seasonal menu proposals." action={canEdit && <DrawerButton drawer="new-hmr-rollout">New HMR rollout</DrawerButton>} />
    <Card className="mb-6 p-5"><p className="text-sm text-zinc-600">Propose a menu from your recipes, with descriptions, prices and reheating notes. Copy an existing rollout to start next month’s proposal.</p></Card>
    {canEdit && <Drawer id="new-hmr-rollout" title="New HMR rollout"><ToGoHeaderForm venues={venues} /></Drawer>}
    {rollups.length === 0 && <p className="text-sm text-zinc-500">No HMR rollouts yet.</p>}
    <div className="grid gap-4 lg:grid-cols-2">{rollups.map(rollup => <Card key={rollup.id} className="p-5"><div className="flex items-start justify-between gap-3"><Link href={`/to-go/${rollup.id}`} className="text-lg font-semibold text-ink hover:underline">{rollup.name}</Link><Badge>{sentenceCase(rollup.status)}</Badge></div><p className="mt-2 text-sm text-zinc-500">{rollup.venue?.name ?? "Company-wide"}, {rollup._count.items} items{rollup.orderCutoff ? `, order cutoff ${rollup.orderCutoff}` : ""}</p>{rollup.pickupNotes && <p className="mt-2 whitespace-pre-wrap text-sm">{rollup.pickupNotes}</p>}<Link href={`/to-go/${rollup.id}/packet?mode=proposal`} className="mt-4 inline-block text-xs text-gold underline">Print menu proposal</Link></Card>)}</div>
  </div>;
}
