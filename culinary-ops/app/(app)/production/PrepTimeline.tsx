import Link from "next/link";
import { hasRole, type AppUser } from "@/lib/auth/session";
import { businessDate, chicagoToday } from "@/lib/prep/prep-dates";
import { loadPlans } from "@/lib/dashboard/plans-data";
import { nextPlan } from "@/lib/dashboard/plans";
import { loadEventPrep } from "@/lib/production/event-prep-data";
import { clockText, methodTimeSuggestions, recipeSteps, wallNow } from "@/lib/production/prep-timeline";
import { preciseNum } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { LinkButton, PageHeader } from "@/components/ui";
import { MethodSteps } from "@/components/MethodSteps";
import { PrintButton } from "@/components/PrintButton";
import { PrepBoard, type BoardItem } from "./PrepBoard";

const fullDay = (date: Date) => date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
/** Kitchen amounts: "14.74 oz", never six decimals. */
const amountText = (value: number, unit: string) => `${preciseNum(Number(value.toFixed(2)) || value)} ${/^\d/.test(unit) ? "× " : ""}${unitLabel(unit)}`;

/** Prep for one event: what to make, how much, and the latest it can start. */
export async function PrepTimeline({ user, event, recipe }: { user: AppUser; event?: string; recipe?: string }) {
  const plans = (await loadPlans(businessDate(chicagoToday()))).filter((plan) => plan.kind !== "Event");
  const plan = plans.find((row) => row.key === event) ?? nextPlan(plans);
  const links = <KitchenLinks user={user} view="timeline" />;
  if (!plan) return <><PageHeader title="Kitchen prep" subtitle="No event with a menu is coming up." />{links}<p className="text-muted">Prep shows here once a banquet, custom menu or festival has a date.</p></>;

  const { items, service, done, byId, byproducts, skipped } = await loadEventPrep(plan);
  const doneBy = new Map(done.map((row) => [row.recipeId, row.userName ?? "someone"]));
  const board: BoardItem[] = items.map((item) => {
    const source = byId.get(item.recipeId)!, times = item.batches ?? 1;
    return {
      id: item.recipeId, name: item.name, makes: item.batches == null ? null : amountText(item.batches * item.yieldQty, item.yieldUnit),
      usedIn: item.usedIn, bars: item.bars, start: item.start, minutes: item.minutes, doneBy: doneBy.get(item.recipeId) ?? null, scaled: item.batches != null,
      amounts: [
        ...source.items.map((line, i) => ({ id: `item-${i}`, amount: amountText(line.quantity * times, line.unit), name: [line.item.name, line.note].filter(Boolean).join(", ") })),
        ...source.components.map((line) => ({ id: `recipe-${line.childId}`, amount: amountText(line.quantity * times, line.unit), name: line.child.name })),
        ...source.byproductUses.map((line) => ({ id: `byproduct-${line.id}`, amount: amountText(line.quantity * times, line.unit), name: `${line.byproduct.name}, left over from ${byId.get(line.byproduct.recipeId)?.name ?? "another recipe"}` })),
      ],
      method: <MethodSteps instructions={source.instructions} />,
      steps: recipeSteps(source), ownSteps: source.timeSteps.length > 0, suggested: methodTimeSuggestions(source.instructions),
    };
  });
  const finished = board.filter((item) => item.doneBy != null).length;
  return <PrepBoard key={plan.key} eventKey={plan.key} items={board} byproducts={byproducts} service={service} now={wallNow()} canEdit={hasRole(user, "MANAGER")} first={recipe ?? null}
    choices={plans.map((row) => ({ key: row.key, label: `${row.name}, ${row.date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}${row.confirmed ? "" : ", not confirmed"}` }))}>
    <PageHeader title={`Prep for ${plan.name}`} subtitle={`${fullDay(plan.date)}${service != null ? ` at ${clockText(service)}` : plan.timeText ? `, ${plan.timeText}` : ""}. ${finished} of ${board.length} done.`}
      action={board.length > 0 && <PrintButton label="Print prep list" />} />
    {links}
    {skipped.length > 0 && <p className="mb-4 text-warn">Left out until fixed: {skipped.map((line) => line.name).join(", ")}. Open the event to give {skipped.length === 1 ? "it" : "them"} an amount or a recipe.</p>}
  </PrepBoard>;
}

export function KitchenLinks({ user, view }: { user: AppUser; view: "timeline" | "events" }) {
  const tab = (on: boolean) => `inline-flex min-h-10 items-center whitespace-nowrap rounded-[7px] px-4 text-[15px] font-medium ${on ? "bg-surface text-brand" : "text-muted hover:text-ink"}`;
  return <div className="no-print mb-6 flex flex-wrap items-center gap-2">
    <nav aria-label="Kitchen views" className="inline-flex max-w-full overflow-x-auto rounded-[9px] bg-control p-[3px]">
      <Link href="/production" aria-current={view === "timeline" ? "page" : undefined} className={tab(view === "timeline")}>Prep timeline</Link>
      <Link href="/production?view=events" aria-current={view === "events" ? "page" : undefined} className={tab(view === "events")}>Event work and shopping</Link>
    </nav>
    <LinkButton href="/production/preservation" variant="secondary">Preservation batches</LinkButton>
    {user.role === "ADMIN" && <LinkButton href="/prep-orders/closeout" variant="secondary">Accounting closeout</LinkButton>}
  </div>;
}
