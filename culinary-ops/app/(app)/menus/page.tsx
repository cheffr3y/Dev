import { Drawer, DrawerButton } from "@/components/Drawer";
import { getVenues } from "@/lib/venues/venue";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { buildMenuRollout, PACKET_MODES, ROLLOUT_STATUSES } from "@/lib/menus/menu-rollout";
import { menuRecipeInclude } from "@/lib/menus/menu-rollout-data";
import { pct } from "@/lib/recipes/costing";
import { Badge, Card, PageHeader } from "@/components/ui";
import { RolloutForm } from "./MenuForms";

export default async function MenusPage() {
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const [rollouts, recipes, venues] = await Promise.all([
    prisma.menuRollout.findMany({ include: { venue: true, items: true }, orderBy: { updatedAt: "desc" } }),
    prisma.recipe.findMany({ include: menuRecipeInclude }),
    getVenues(),
  ]);
  return <div>
    <PageHeader title="Menu Rollouts" subtitle="Engineer the menu. Prepare the launch. Give every station one source of truth." action={canEdit && <DrawerButton drawer="new-menu-rollout">+ New Menu Rollout</DrawerButton>} />
    {canEdit && <Drawer id="new-menu-rollout" title="New menu rollout"><RolloutForm venues={venues} /></Drawer>}
    {rollouts.length === 0 && <Card className="p-10 text-center text-zinc-500">No menu rollouts yet. Create a rollout to curate dishes and opening pars.</Card>}
    {ROLLOUT_STATUSES.map(status => {
      const matches = rollouts.filter(rollout => rollout.status === status);
      if (!matches.length) return null;
      return <section key={status} className="mb-8"><h2 className="mb-3 font-mono text-xs tracking-widest text-gold">{status}</h2><div className="grid gap-4 lg:grid-cols-2">{matches.map(rollout => {
        const plan = buildMenuRollout(rollout, recipes);
        return <Card key={rollout.id} className="p-5"><div className="flex justify-between gap-3"><Link href={`/menus/${rollout.id}`} className="font-display text-2xl text-[#4B1F3B] hover:underline">{rollout.name}</Link><Badge>{rollout.items.length} dishes</Badge></div>{rollout.subtitle && <p className="mt-1 text-sm text-zinc-500">{rollout.subtitle}</p>}<p className="mt-3 font-mono text-xs text-zinc-600">{rollout.venue?.name ?? "Company-wide"} · Avg food cost {pct(plan.averageFcp)} ({plan.validatedDishes} of {rollout.items.length} dishes validated) · Target {pct(rollout.targetFcp)}</p><div className="mt-4 flex flex-wrap gap-2 text-xs">{PACKET_MODES.map(packet => <Link key={packet.mode} href={`/menus/${rollout.id}/packet?mode=${packet.mode}`} className="rounded-full border border-hairline px-3 py-1 font-medium text-ink hover:border-zinc-400 hover:bg-stone">{packet.short}</Link>)}</div></Card>;
      })}</div></section>;
    })}
  </div>;
}
