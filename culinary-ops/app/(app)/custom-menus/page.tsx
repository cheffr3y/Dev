import { Drawer, DrawerButton } from "@/components/Drawer";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues } from "@/lib/venues/venue";
import { buildCustomMenuPlan, CUSTOM_MENU_STATUSES, formatMenuDate, isPastMenu, sortConfirmedMenus } from "@/lib/menus/custom-menu";
import { customMenuLineInclude, customMenuRecipeSelect } from "@/lib/menus/custom-menu-data";
import { money, pct } from "@/lib/recipes/costing";
import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { CustomMenuForm } from "./CustomMenuForms";
import { markCustomMenuComplete } from "./actions";

export default async function CustomMenusPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const [menus, venues] = await Promise.all([
    prisma.customMenu.findMany({ include: { venue: true, items: { include: customMenuLineInclude } }, orderBy: [{ date: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }] }),
    getVenues(),
  ]);
  const recipes = menus.some((menu) => menu.items.length) ? await prisma.recipe.findMany({ select: customMenuRecipeSelect }) : [];

  return <div>
    <PageHeader title="Custom menus" subtitle="One-off menus: an à la carte limited menu, a ticketed dinner, a pop-up, a banquet or a tasting. Cost every plate, set prices, then print a packet with recipes, allergens and descriptions." action={canEdit && <DrawerButton drawer="new-custom-menu">New custom menu</DrawerButton>} />
    {canEdit && <Drawer id="new-custom-menu" title="New custom menu" openOnLoad={params.new === "1"}><CustomMenuForm venues={venues} defaultVenueId={user.homeVenueId} /></Drawer>}
    {menus.length === 0 && <Card className="p-10 text-center text-zinc-500">No custom menus yet. Start one for an internal event, a pop-up or a tasting.</Card>}
    {CUSTOM_MENU_STATUSES.map((status) => {
      const found = menus.filter((menu) => menu.status === status);
      const matches = status === "CONFIRMED" ? sortConfirmedMenus(found) : found;
      if (!matches.length) return null;
      return <section key={status} className="mb-8">
        <h2 className="mb-3 text-lg font-semibold tracking-[-0.02em]">{status.charAt(0) + status.slice(1).toLowerCase()}</h2>
        <div className="grid gap-4 lg:grid-cols-2">{matches.map((menu) => {
          const plan = buildCustomMenuPlan(menu, menu.items, recipes);
          const past = status === "CONFIRMED" && isPastMenu(menu);
          const when = [formatMenuDate(menu.date, "short") ?? "No date yet", menu.serviceTime, menu.venue?.name].filter(Boolean).join(", ");
          return <Card key={menu.id} className="p-5">
            <div className="flex justify-between gap-3">
              <Link href={`/custom-menus/${menu.id}`} className="text-lg font-semibold text-ink hover:underline">{menu.name}</Link>
              <Badge>{menu.items.length} {menu.items.length === 1 ? "dish" : "dishes"}</Badge>
            </div>
            <p className="mt-1 text-sm text-zinc-500">{past && <Badge color="amber" className="mr-2">Past date</Badge>}{when}</p>
            <p className="mt-3 text-xs text-zinc-600">
              {plan.aLaCarte
                ? <>À la carte, {plan.pricedDishes} of {plan.rows.length} priced{plan.averageFcp != null && `, avg food cost ${pct(plan.averageFcp)}`}{plan.overTargetDishes > 0 && `, ${plan.overTargetDishes} over target`}</>
                : plan.ticket
                ? <>Ticketed, {menu.guestCount} guests, up to {money(plan.ticket.highCost)} food cost per ticket{plan.ticket.suggestedPrice != null && `, charge at least $${plan.ticket.suggestedPrice}${plan.ticket.complete ? "" : " (estimate)"}`}{menu.pricePerGuest ? `, priced ${money(menu.pricePerGuest)}` : ""}</>
                : <>{menu.guestCount} guests. Food cost {money(plan.totalCost)}{plan.costPerGuest != null && `, ${money(plan.costPerGuest)} per guest`}{plan.fcp != null && `, ${pct(plan.fcp)} of price`}</>}
            </p>
            {plan.issueCount > 0 && <p className="mt-2 text-xs text-watch-800">{plan.issueCount} {plan.issueCount === 1 ? "dish needs" : "dishes need"} attention</p>}
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-data">
              <Link href={`/custom-menus/${menu.id}/packet`} className="underline">Full packet (with costing)</Link>
              <Link href={`/custom-menus/${menu.id}/packet?copy=kitchen`} className="underline">Kitchen / client copy</Link>
              {menu.recap != null && <Link href={`/custom-menus/${menu.id}/recap`} className="underline">Recap</Link>}
            </div>
            {past && canEdit && <form action={markCustomMenuComplete} className="mt-4 border-t border-hairline pt-3">
              <input type="hidden" name="id" value={menu.id} />
              <Button variant="secondary" aria-label={`Mark complete: ${menu.name}`}>Mark complete</Button>
            </form>}
          </Card>;
        })}</div>
      </section>;
    })}
  </div>;
}
