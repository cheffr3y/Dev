import Link from "next/link";
import { hasRole } from "@/lib/auth/session";
import { requirePrepUser } from "@/lib/auth/prep-session";
import { loadMorningPulse } from "@/lib/dashboard/morning-pulse-data";
import { addDays, fmtShortDate } from "@/lib/banquets/banquet-week";
import { pct } from "@/lib/recipes/costing";
import { Badge, Card, CardHeader, LinkButton, PageHeader } from "@/components/ui";
import { loadCustomMenuWatchlist } from "@/lib/dashboard/custom-menu-watchlist-data";
import { buildWeekLoad } from "@/lib/dashboard/week-load";
import { loadWorkList } from "@/lib/dashboard/work-list-data";
import type { WorkItem } from "@/lib/dashboard/work-list";

export default async function DashboardPage() {
  const user = await requirePrepUser();
  // Today always shows every venue (Jeff, 2026-11-29 and 2026-12-27); the Default venue picker never filters it.
  // The closeout queue is not loaded: Daily Prep is hidden since the commissary closed (2026-11-29).
  const pulse = await loadMorningPulse(null, false);
  const { integrity, margins, dates } = pulse;
  // Roadmap 4.9: the ranked "needs you now" list and the next 72 hours.
  const work = await loadWorkList(null, hasRole(user, "MANAGER"));
  // Only when the menu watchlist is empty: over-target dishes on what is booked next.
  const custom = margins.rows.length ? null : await loadCustomMenuWatchlist(dates.start);
  const { rows: load, guests, missingGuests } = buildWeekLoad({ banquets: pulse.banquets, events: pulse.events, menus: pulse.customMenus, festivals: pulse.festivals });
  const kinds = ([["Banquet", "banquets"], ["Event", "events"], ["Custom menu", "custom menus"], ["Festival", "festivals"]] as const)
    .map(([kind, many]) => { const n = load.filter(row => row.kind === kind).length; return `${n} ${n === 1 ? kind.toLowerCase() : many}`; });

  return (
    <div>
      <PageHeader title="Today"
        subtitle={`${fmtShortDate(dates.start)} · All venues · Welcome, ${user.name.split(" ")[0]}`}
        action={hasRole(user, "MANAGER") && <>
          <LinkButton href="/invoices?new=1" variant="secondary">Upload invoice</LinkButton>
          <LinkButton href="/recipes/import" variant="secondary">Paste a recipe</LinkButton>
          <LinkButton href="/custom-menus?new=1" variant="secondary">New custom menu</LinkButton>
        </>} />
      <p className="mb-5 text-sm text-zinc-500">Upcoming service and the decisions that need your attention.</p>

      <Card className="mb-5" aria-label="Needs you now">
        <CardHeader><h2>Needs you now</h2></CardHeader>
        <div className="grid gap-0 lg:grid-cols-[2fr_1fr]">
          <div>
            {work.items.length ? <ol className="divide-y divide-hairline">{work.items.map(item => <WorkRow key={item.key} item={item} />)}</ol>
              : <p className="p-4 text-sm text-zinc-600">Nothing needs you right now. Plans for the week have headcounts and menus, and this week&apos;s dishes are priced.</p>}
          </div>
          <section aria-label="Next 72 hours" className="border-t border-hairline p-4 lg:border-l lg:border-t-0">
            <h3 className="text-xs uppercase tracking-[0.04em] text-zinc-500 font-semibold">Next 72 hours</h3>
            {work.next72.length ? <ul className="mt-2 space-y-2 text-sm">{work.next72.map(plan => <li key={`${plan.kind}-${plan.id}`}>
              <Link href={plan.href} className="hover:underline"><span className="font-medium text-ink">{plan.name}</span></Link>
              <span className="block text-xs text-zinc-500">{plan.kind} · {fmtShortDate(plan.date)}{plan.guestCount != null && plan.guestCount > 0 ? ` · ${plan.guestCount} guests` : ""}{plan.orders ? ` · ${plan.orders.toLocaleString("en-US")} expected orders` : ""}</span>
            </li>)}</ul> : <p className="mt-2 text-sm text-zinc-500">Nothing scheduled.</p>}
          </section>
        </div>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="space-y-5">
        <Card aria-label="This week’s load">
          <CardHeader><h2>This week’s event & banquet load</h2></CardHeader>
          {load.length > 0 && <div className="p-4">
            <p className="text-3xl font-semibold tabular-nums text-ink">{load.length}<span className="ml-2 text-sm font-normal text-zinc-500">scheduled · {guests} pax{missingGuests ? ` (${missingGuests} without a guest count)` : ""}</span></p>
            <p className="mt-2 text-xs text-zinc-500">{fmtShortDate(dates.start)} – {fmtShortDate(addDays(dates.end, -1))} · {kinds.join(" · ")}</p>
          </div>}
          {load.length ? <ul className="divide-y divide-hairline">
            {load.slice(0, 7).map(row => <li key={`${row.kind}-${row.id}`}>
              <Link href={row.href} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-stone">
                <span className="min-w-0"><span className="block font-medium text-ink">{row.name}</span><span className="text-xs text-zinc-500">{[row.kind, row.detail].filter(Boolean).join(" · ")}</span></span>
                <span className="shrink-0 text-xs tabular-nums text-zinc-500">{fmtShortDate(row.date)}</span>
              </Link>
            </li>)}
          </ul> : <p className="p-4 text-sm text-zinc-500">No active events scheduled in the next seven days.</p>}
          {load.length > 7 && <p className="p-4 text-xs text-zinc-500">Showing the next 7 of {load.length}. <Link href="/banquets" className="underline">Banquets</Link> · <Link href="/events" className="underline">Events</Link> · <Link href="/custom-menus" className="underline">Custom Menus</Link> · <Link href="/festivals" className="underline">Festivals</Link></p>}
        </Card>

        <Card>
          <CardHeader><h2>Menu margin watchlist</h2></CardHeader>
          <div className="p-4">
            {margins.rows.length > 0 ? <p className="text-3xl font-semibold tabular-nums text-ink">{margins.rows.length}<span className="ml-2 text-sm font-normal text-zinc-500">{margins.rows.length === 1 ? "dish" : "dishes"} above target</span></p>
              : <p className="text-sm text-zinc-500">{pulse.activeMenus ? `No fully costed dishes are above target on ${pulse.activeMenus} active ${pulse.activeMenus === 1 ? "menu" : "menus"}.` : "No active menus."}</p>}
            {margins.rows.length > 0 && <p className="mt-2 text-xs text-zinc-500">{pulse.activeMenus} active {pulse.activeMenus === 1 ? "menu" : "menus"} · All venues · Current catalog costs</p>}
            {margins.needsReview > 0 && <p className="mt-3 text-xs text-watch-700">{margins.needsReview} {margins.needsReview === 1 ? "dish needs" : "dishes need"} price, yield, or unit review before a reliable margin can be calculated.</p>}
          </div>
          {custom && custom.menus > 0 && <section aria-label="Upcoming custom menus" className="border-t border-hairline">
            <p className="px-4 pt-3 text-sm text-ink">{custom.rows.length
              ? <><strong>{custom.rows.length}</strong> above target on upcoming confirmed custom menus</>
              : `Nothing with a full cost is above target on ${custom.menus} upcoming confirmed custom ${custom.menus === 1 ? "menu" : "menus"}.`}</p>
            {custom.needsReview > 0 && <p className="px-4 pt-1 text-xs text-watch-700">{custom.needsReview} more {custom.needsReview === 1 ? "needs" : "need"} a selling price or a complete cost before the margin can be checked.</p>}
            <ul className="mt-2 divide-y divide-hairline">{custom.rows.slice(0, 5).map(row => <li key={row.id}>
              <Link href={`/custom-menus/${row.menuId}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-stone">
                <span className="min-w-0"><span className="block font-medium text-ink">{row.title}</span><span className="text-xs text-zinc-500">{row.menuName} · {fmtShortDate(row.date)}</span></span>
                <span className="shrink-0 text-right"><Badge color="red">{pct(row.fcp)}</Badge><span className="mt-1 block text-xs tabular-nums text-zinc-500">Target {pct(row.target)}</span></span>
              </Link>
            </li>)}</ul>
          </section>}
          {margins.rows.length > 0 && <ul className="divide-y divide-hairline">{margins.rows.slice(0, 5).map(row => <li key={row.id}>
            <Link href={`/menus/${row.menuId}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-stone">
              <span className="min-w-0"><span className="block font-medium text-ink">{row.title}</span><span className="text-xs text-zinc-500">{row.menuName}{row.stale ? " · Stale ingredient prices" : ""}</span></span>
              <span className="shrink-0 text-right"><Badge color="red">{pct(row.fcp)}</Badge><span className="mt-1 block text-xs tabular-nums text-zinc-500">Target {pct(row.target)}</span></span>
            </Link>
          </li>)}</ul>}
          <div className={`px-4 pb-4 ${margins.rows.length || custom?.menus ? "pt-4" : ""}`}>{custom && custom.rows.length > 0 ? <Link href="/custom-menus" className="text-sm text-action hover:underline">{custom.rows.length > 5 ? `Review custom menus · ${custom.rows.length - 5} more flagged →` : "Review custom menus →"}</Link> : <Link href="/menus" className="text-sm text-action hover:underline">{margins.rows.length > 5 ? `Review all menus · ${margins.rows.length - 5} more flagged dishes →` : "Review menus →"}</Link>}</div>
        </Card>
        </div>

        <Card>
          <CardHeader><h2>Costing & price integrity</h2></CardHeader>
          <div className="space-y-4 p-4">
            <div className="flex items-center justify-between gap-3">
              <p><strong className="text-3xl tabular-nums text-ink">{integrity.total}</strong><span className="ml-2 text-sm text-zinc-500">{integrity.total === 1 ? "ingredient is" : "ingredients are"} missing a price, unit or vendor</span></p>
              <Badge color={integrity.total ? "amber" : "green"}>{integrity.total ? "Review needed" : "Prices, units & vendors set"}</Badge>
            </div>
            <dl className="grid grid-cols-3 gap-3 text-xs text-zinc-500">
              <div><dt>Missing cost</dt><dd className="mt-1 text-lg tabular-nums text-ink">{integrity.missingCost}</dd></div>
              <div><dt>Missing unit</dt><dd className="mt-1 text-lg tabular-nums text-ink">{integrity.missingUnit}</dd></div>
              <div><dt>No vendor</dt><dd className="mt-1 text-lg tabular-nums text-ink">{integrity.missingVendor}</dd></div>
            </dl>
            <p className="text-xs text-zinc-500">Company-wide · {integrity.inUse} ingredients used in recipes, custom menus or festival counts. Each ingredient counts once in the total.</p>
            <LinkButton href={hasRole(user, "MANAGER") ? "/cleanup#integrity" : "/items?flag=integrity"} variant="secondary">Review ingredient integrity →</LinkButton>
          </div>
        </Card>
      </div>
    </div>
  );
}

const LEVEL: Record<WorkItem["level"], { label: string; color: "red" | "amber" | "gray" }> = {
  now: { label: "Now", color: "red" }, soon: { label: "This week", color: "amber" }, review: { label: "Review", color: "gray" },
};
function WorkRow({ item }: { item: WorkItem }) {
  return <li>
    <Link href={item.href} className="group flex items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-stone hover:shadow-[inset_3px_0_0_var(--color-primary)]">
      <span className="mt-0.5 w-20 shrink-0"><Badge color={LEVEL[item.level].color}>{LEVEL[item.level].label}</Badge></span>
      <span className="min-w-0 flex-1"><span className="block font-medium text-ink group-hover:underline">{item.title}</span><span className="text-xs text-zinc-600">{item.detail}</span></span>
      <span aria-hidden="true" className="self-center text-lg leading-none text-zinc-500 group-hover:text-ink">›</span>
    </Link>
  </li>;
}
