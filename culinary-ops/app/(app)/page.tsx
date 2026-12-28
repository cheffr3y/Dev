import Link from "next/link";
import { hasRole } from "@/lib/auth/session";
import { requirePrepUser } from "@/lib/auth/prep-session";
import { loadMorningPulse } from "@/lib/dashboard/morning-pulse-data";
import { fmtShortDate } from "@/lib/banquets/banquet-week";
import { money, num, pct } from "@/lib/recipes/costing";
import { cn, KeyFigures, LinkButton, TwoPane } from "@/components/ui";
import { ValueBars } from "@/components/Bars";
import { loadCustomMenuWatchlist } from "@/lib/dashboard/custom-menu-watchlist-data";
import { buildWeekLoad } from "@/lib/dashboard/week-load";
import { loadWorkList } from "@/lib/dashboard/work-list-data";
import { costRowsToClean, eventBlockers, topShare, type EventSummary, type TodoRow } from "@/lib/dashboard/next-event";
import { loadLowTickets, loadNextEvent, loadUnmatchedInvoices } from "@/lib/dashboard/next-event-data";
import { dayName, daysAway, nextPlan } from "@/lib/dashboard/plans";
import { loadPlans } from "@/lib/dashboard/plans-data";
import { clockText, dayText, wallNow } from "@/lib/production/prep-timeline";

const whole = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const link = "text-data underline underline-offset-4";
const heading = "text-lg font-semibold tracking-[-0.02em]";

export default async function DashboardPage() {
  const user = await requirePrepUser(), manager = hasRole(user, "MANAGER");
  // Today always shows every venue (Jeff, 2026-11-29 and 2026-12-27); the Default venue picker never filters it.
  // The closeout queue is not loaded: Daily prep is hidden since the commissary closed (2026-11-29).
  const pulse = await loadMorningPulse(null, false);
  const { integrity, margins, dates } = pulse, today = dates.start, now = wallNow();
  const plans = await loadPlans(today), next = nextPlan(plans);
  const [event, work, tickets, invoices, custom] = await Promise.all([
    next ? loadNextEvent(next) : null,
    loadWorkList(null, manager),
    loadLowTickets(today),
    manager ? loadUnmatchedInvoices() : null, // Staff can't open Invoices.
    // Only when the menu watchlist is empty: over-target dishes on what is booked next.
    margins.rows.length ? null : loadCustomMenuWatchlist(today),
  ]);
  const { rows: load, guests, missingGuests } = buildWeekLoad({ banquets: pulse.banquets, events: pulse.events, menus: pulse.customMenus, festivals: pulse.festivals });
  const kinds = ([["Banquet", "banquets"], ["Event", "events"], ["Custom menu", "custom menus"], ["Festival", "festivals"]] as const)
    .flatMap(([kind, many]) => { const n = load.filter((row) => row.kind === kind).length; return n ? [`${n} ${n === 1 ? kind.toLowerCase() : many}`] : []; });
  // A draft in the next three days isn't part of the week's load, but it's close enough to mention.
  const drafts = work.next72.filter((plan) => plan.kind === "Custom menu" && !pulse.customMenus.some((menu) => menu.id === plan.id));

  const own = next ? work.items.filter((item) => item.key.endsWith(`:${next.id}`)) : [];
  const before: TodoRow[] = next ? [
    ...own.map((item) => ({ key: item.key, todo: item.title.replace(`${next.name}: `, "").replace(/^./, (letter) => letter.toUpperCase()), why: item.detail.replace(/^[^·]*· /, ""), action: "Fix", href: item.href })),
    ...(event ? eventBlockers({ href: next.href, prepHref: `/production?event=${encodeURIComponent(next.key)}`, ...event, now, over: event.summary.over,
      startText: (start) => start < now ? "now" : `by ${clockText(start)}${dayText(start, now) === "today" ? "" : ` ${dayText(start, now)}`}` }) : []),
  ] : [];
  before.sort((a, b) => Number(b.key === "allergens") - Number(a.key === "allergens"));
  // This week's own label count would repeat the row above when the next event is the whole week.
  const others: TodoRow[] = work.items.filter((item) => !own.includes(item) && !(item.key === "labels" && event && parseInt(item.title) <= event.unchecked)).map((item) => ({ key: item.key, todo: item.title, why: item.detail.replaceAll(" · ", ". "), action: "Open", href: item.href }));
  const cleanup = costRowsToClean({ invoices, unpriced: integrity.missingCost, tickets });

  const main = <>
    <header className="mb-6">
      <p className="flex flex-wrap gap-x-4 text-[15px] text-muted"><span>{today.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}</span><span>All venues</span>{next && !next.confirmed && <span>Not confirmed yet</span>}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="min-w-0 flex-1 basis-80 text-title [overflow-wrap:anywhere] md:text-[2.25rem] md:leading-tight">{next ? `${next.name} ${daysAway(next.date, today)}` : "Nothing is on the calendar"}</h1>
        {next && <LinkButton href={next.href}>Open the event</LinkButton>}
      </div>
    </header>
    {event ? <KeyFigures label={`${next!.name} numbers`} figures={figures(event.summary)} /> : next && <p className="text-muted">No banquet or custom menu is linked, so there are no numbers yet. <Link href={next.href} className={link}>Link its menu</Link>.</p>}
    {manager && <div aria-label="Quick actions" role="group" className="mt-6 flex flex-wrap gap-2">
      <LinkButton href="/invoices?new=1" variant="secondary">Upload invoice</LinkButton>
      <LinkButton href="/recipes/import" variant="secondary">Paste a recipe</LinkButton>
      <LinkButton href="/custom-menus?new=1" variant="secondary">New custom menu</LinkButton>
    </div>}

    {next && <Todo title={`Before ${dayName(next.date, today) === "today" ? "service today" : dayName(next.date, today)}`} rows={before} empty={`Nothing is holding up ${next.name}.`} />}
    {others.length > 0 && <Todo title="Also this week" rows={others} empty="" />}
    <Todo title="Costs to clean up" rows={cleanup} empty="No costs need cleaning up." />

    <section aria-label="Coming up" className="mt-10">
      <h2 className={heading}>Coming up this week</h2>
      {load.length ? <>
        <p className="mt-1 text-muted">{fmtShortDate(today)} to {fmtShortDate(new Date(dates.end.getTime() - 86400000))}. {kinds.join(", ")}{guests > 0 ? `. ${guests.toLocaleString("en-US")} guests` : ""}{missingGuests ? `, ${missingGuests} without a guest count` : ""}.</p>
        <ul className="mt-2 border-t border-line">{load.slice(0, 7).map((row) => <li key={`${row.kind}-${row.id}`} className="border-b border-line">
          <Link href={row.href} className="flex min-h-12 items-center justify-between gap-4 py-2 hover:bg-panel"><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{row.name}</span><span className="block text-[13px] text-muted">{[row.kind, ...row.detail.split(" · ")].filter(Boolean).join(", ").replace("pax not entered", "guests not entered").replace(/ pax\b/, " guests")}</span></span><span className="shrink-0 text-muted">{fmtShortDate(row.date)}</span></Link>
        </li>)}</ul>
        {load.length > 7 && <p className="mt-2 text-[13px] text-muted">Showing the next 7 of {load.length}. See all <Link href="/banquets" className={link}>banquets</Link>, <Link href="/events" className={link}>events</Link>, <Link href="/custom-menus" className={link}>custom menus</Link> and <Link href="/festivals" className={link}>festivals</Link>.</p>}
      </> : <p className="mt-1 text-muted">Nothing in the next seven days.{next ? ` ${next.name} ${daysAway(next.date, today)}.` : ""}</p>}
      {drafts.length > 0 && <p className="mt-2 text-muted">Still a draft in the next three days: {drafts.map((plan, i) => <span key={plan.id}>{i > 0 && ", "}<Link href={plan.href} className={link}>{plan.name}</Link></span>)}.</p>}
    </section>

    <Watchlist margins={margins} activeMenus={pulse.activeMenus} custom={custom} />

    <section aria-label="Ingredient details" className="mt-10">
      <h2 className={heading}>Ingredient prices, units and vendors</h2>
      <p className="mt-1">{integrity.total ? <><strong>{integrity.total}</strong> {integrity.total === 1 ? "ingredient is" : "ingredients are"} missing a price, unit or vendor.</> : "Every ingredient in use has a price, unit and vendor."}</p>
      {integrity.total > 0 && <p className="mt-1 text-muted">{integrity.missingCost} without a price, {integrity.missingUnit} without a unit, {integrity.missingVendor} without a vendor. Each ingredient counts once in the total, out of {integrity.inUse} used in recipes, custom menus or festival counts.</p>}
      <p className="mt-2"><Link href={manager ? "/cleanup#integrity" : "/items?flag=integrity"} className={link}>Review ingredient details</Link></p>
    </section>
  </>;

  const bars = event?.summary.bars, share = bars && topShare(bars), day = next && dayName(next.date, today);
  const whose = !day || day === "today" ? "today’s" : /\d/.test(day) ? "the" : `${day}’s`;
  if (!bars?.rows.length) return main;
  return <TwoPane panelLabel="Where the money is" panel={<>
    <h2 className={heading}>Where {whose} {bars.kind === "margin" ? "margin comes from" : "food cost goes"}</h2>
    {share && <p className="mb-3 mt-0.5 text-muted">{share}</p>}
    <ValueBars label={bars.kind === "margin" ? "Margin by dish" : "Food cost by dish"} rows={bars.rows} format={whole} />
  </>}>{main}</TwoPane>;
}

function figures(summary: EventSummary) {
  const { sales, cost, margin, foodCost, target, orders, guests, costOnly } = summary, unknown = "Not yet";
  return [
    ...(costOnly ? [{ label: "Food cost", value: cost == null ? unknown : whole(cost), note: cost == null ? "Some dishes aren’t fully costed" : undefined }]
      : [{ label: "Gross margin", value: margin == null ? unknown : whole(margin), note: margin == null ? "Needs every order, price and cost" : undefined }, { label: "Sales", value: sales == null ? unknown : whole(sales) },
        { label: target == null ? "Food cost" : `Food cost, target ${num(target)}%`, value: foodCost == null ? unknown : <span className={cn(target != null && foodCost > target && "text-danger")}>{pct(foodCost)}</span> }]),
    ...(orders != null ? [{ label: "Orders", value: orders ? orders.toLocaleString("en-US") : "Not entered" }] : []),
    ...(guests != null ? [{ label: "Guests", value: guests > 0 ? guests.toLocaleString("en-US") : "Not entered" }] : []),
    ...(costOnly && cost != null && guests ? [{ label: "Cost per guest", value: money(cost / guests) }] : []),
  ];
}

function Todo({ title, rows, empty }: { title: string; rows: TodoRow[]; empty: string }) {
  return <section aria-label={title} className="mt-10">
    <h2 className={heading}>{title}</h2>
    {rows.length === 0 ? <p className="mt-1 text-muted">{empty}</p> : <table className="todo-table mt-2 w-full text-left">
      <thead><tr><th scope="col" className="w-[39%]">To do</th><th scope="col">Why</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.key}>
        <th scope="row" className={cn(row.danger && "text-danger")}>{row.todo}</th>
        <td className="text-muted">{row.why}</td>
        <td className="todo-action"><Link href={row.href} aria-label={`${row.action}: ${row.todo}`} className="inline-flex min-h-11 items-center whitespace-nowrap font-medium text-data hover:underline">{row.action}</Link></td>
      </tr>)}</tbody>
    </table>}
  </section>;
}

function Watchlist({ margins, activeMenus, custom }: { margins: Awaited<ReturnType<typeof loadMorningPulse>>["margins"]; activeMenus: number; custom: Awaited<ReturnType<typeof loadCustomMenuWatchlist>> | null }) {
  const rows = margins.rows.length ? margins.rows.map((row) => ({ id: row.id, title: row.title, fcp: row.fcp, target: row.target, href: `/menus/${row.menuId}`, where: `${row.menuName}${row.stale ? ", with out-of-date prices" : ""}` }))
    : (custom?.rows ?? []).map((row) => ({ id: row.id, title: row.title, fcp: row.fcp, target: row.target, href: `/custom-menus/${row.menuId}`, where: `${row.menuName}, ${fmtShortDate(row.date)}` }));
  const all = margins.rows.length || !custom?.rows.length ? { href: "/menus", name: "Review menus" } : { href: "/custom-menus", name: "Review custom menus" };
  return <section aria-label="Dishes over target" className="mt-10">
    <h2 className={heading}>Dishes over their food cost target</h2>
    <p className="mt-1 text-muted">{margins.rows.length ? `${margins.rows.length} on ${activeMenus} active ${activeMenus === 1 ? "menu" : "menus"}, at today’s ingredient costs.`
      : `${activeMenus ? `No fully costed dish is over target on ${activeMenus} active ${activeMenus === 1 ? "menu" : "menus"}.` : "No active menus."}${custom?.menus ? custom.rows.length ? ` ${custom.rows.length} over target on upcoming confirmed custom menus.` : ` Nothing with a full cost is over target on ${custom.menus} upcoming confirmed custom ${custom.menus === 1 ? "menu" : "menus"}.` : ""}`}</p>
    {margins.needsReview > 0 && <p className="mt-1 text-warn">{margins.needsReview} {margins.needsReview === 1 ? "dish needs" : "dishes need"} a price, yield or unit fix before the margin can be worked out.</p>}
    {custom && custom.needsReview > 0 && <p className="mt-1 text-warn">{custom.needsReview} on custom menus {custom.needsReview === 1 ? "needs" : "need"} a selling price or a complete cost before the margin can be checked.</p>}
    {rows.length > 0 && <ul className="mt-2 border-t border-line">{rows.slice(0, 5).map((row) => <li key={row.id} className="border-b border-line">
      <Link href={row.href} className="flex min-h-12 items-center justify-between gap-4 py-2 hover:bg-panel"><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{row.title}</span><span className="block text-[13px] text-muted">{row.where}</span></span>
        <span className="shrink-0 text-right"><span className="block font-semibold text-danger">{pct(row.fcp)}</span><span className="block text-[13px] text-muted">Target {pct(row.target)}</span></span></Link>
    </li>)}</ul>}
    <p className="mt-2"><Link href={all.href} className={link}>{all.name}{rows.length > 5 ? `, ${rows.length - 5} more over target` : ""}</Link></p>
  </section>;
}
