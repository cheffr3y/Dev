import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintController } from "@/components/PrintController";
import { Notice, PageHeader } from "@/components/ui";
import { Wordmark } from "@/components/Brand";
import { hasRole, requireUser } from "@/lib/auth/session";
import { buildCustomMenuPlan, formatMenuDate } from "@/lib/menus/custom-menu";
import { loadCustomMenu } from "@/lib/menus/custom-menu-data";
import { difference, projectedDishes, readRecap, recapNumbers, recapReady, recapSummary, wholeDollars, type EventRecap } from "@/lib/menus/custom-menu-recap";
import { num, pct } from "@/lib/recipes/costing";
import styles from "../packet/packet.module.css";
import { RecapCharts } from "./RecapCharts";
import { ResultsForm } from "./ResultsForm";

const stamp = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

export default async function CustomMenuRecap({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const { menu, recipes } = await loadCustomMenu(id);
  if (!menu) notFound();
  const recap = readRecap(menu.recap), canEdit = hasRole(user, "MANAGER");
  const dishes = recap?.dishes ?? projectedDishes(buildCustomMenuPlan(menu, menu.items, recipes));
  const open = canEdit && (recap != null || recapReady(menu)) && dishes.length > 0;
  const numbers = recap && recapNumbers(recap.dishes);
  const context = [formatMenuDate(menu.date), menu.serviceTime, menu.venue?.name].filter(Boolean).join(" · ");
  const form = open && <ResultsForm key={recap?.savedAt ?? "new"} menuId={id} recap={recap} dishes={dishes} />;

  return <div>
    <div className="no-print mx-auto max-w-[8.5in]">
      <Link href={`/custom-menus/${id}`} className="text-sm text-data underline underline-offset-4">Back to {menu.name}</Link>
      {!recap && <>
        <PageHeader title={`${menu.name} results`} subtitle="Enter what each dish sold, from your Toast item sales report. You’ll get a recap against your projection to print or send as a PDF." />
        {form || <p className="text-muted">{menu.style !== "A_LA_CARTE" ? "Recaps are for à la carte menus. For a per-guest or ticketed event, use the reconciliation on its proposal." : canEdit ? "Results can be entered from the day of the event, once the menu has dishes." : "No results entered yet."}</p>}
      </>}
      {recap && numbers && <>
        {numbers.waiting.length > 0 && <Notice kind="warn" className="mt-4" title="The totals aren’t finished.">No count yet for {numbers.waiting.join(", ")}. Enter 0 if none sold.</Notice>}
        {numbers.unpriced.length > 0 && <Notice kind="warn" className="mt-4" title="Some sales are missing.">{numbers.unpriced.join(", ")} sold without a price. Enter net sales.</Notice>}
        {numbers.uncosted.length > 0 && <Notice kind="warn" className="mt-4" title="Food cost and margin aren’t complete.">{numbers.uncosted.join(", ")} can’t be fully costed. Fix the recipe or ingredient price, then choose Update from menu.</Notice>}
        {form && <details key={recap.savedAt} className="my-4" open={numbers.waiting.length > 0}><summary className="cursor-pointer py-2 text-[15px] text-data">Edit results and notes</summary><div className="mt-2 rounded-xl border border-line-strong p-5">{form}</div></details>}
      </>}
    </div>
    {recap && numbers && <PrintController label="Print / Save as PDF"><RecapSheet recap={recap} numbers={numbers} name={menu.name} context={context} /></PrintController>}
  </div>;
}

function RecapSheet({ recap, numbers, name, context }: { recap: EventRecap; numbers: ReturnType<typeof recapNumbers>; name: string; context: string }) {
  const { rows, projected, actual } = numbers, summary = recapSummary(recap);
  const against = (shown: string, gap: string | null) => `Projected ${shown}${gap ? ` (${gap})` : ""}`;
  // A half-entered night would draw a false picture, and two dishes need no chart.
  const charts = actual.margin != null && projected.margin != null && rows.filter((row) => (row.sold ?? 0) > 0).length > 2;
  const sections = [...new Set(rows.map((row) => row.section))];
  return <div className={`recipe-print mx-auto max-w-[8.5in] ${styles.packet}`}>
    <section className={styles.sheet} aria-labelledby="recap-title">
      <header className="border-b-2 border-ink pb-3 print:pb-2">
        <p className="font-mono text-xs uppercase tracking-wider text-zinc-600">Event recap · Internal</p>
        <h1 id="recap-title" className="mt-1 font-display text-4xl leading-tight text-ink print:mt-0 print:text-3xl">{name}</h1>
        {context && <p className="mt-1 text-sm text-zinc-700">{context}</p>}
      </header>
      <dl aria-label="Results" className="mt-4 print:mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
        <Metric label="Sales" value={wholeDollars(actual.sales)} detail={against(wholeDollars(projected.sales), difference(actual.sales, projected.sales, "money"))} />
        <Metric label="Gross margin" value={wholeDollars(actual.margin)} detail={against(wholeDollars(projected.margin), difference(actual.margin, projected.margin, "money"))} />
        <Metric label="Food cost" value={actual.foodCost == null ? "Not yet" : pct(actual.foodCost)} detail={against(projected.foodCost == null ? "not known" : pct(projected.foodCost), difference(actual.foodCost, projected.foodCost, "points"))} />
        <Metric label="Orders" value={actual.orders == null ? "Not yet" : num(actual.orders)} detail={against(num(projected.orders), difference(actual.orders, projected.orders, "count"))} />
      </dl>
      {summary.length > 0 && <ul aria-label="Summary" className="mt-4 list-disc gap-x-8 space-y-1 pl-5 text-sm sm:columns-2 print:mt-3 print:columns-2 print:space-y-0.5 print:text-[12px]">{summary.map((line) => <li key={line} className="break-inside-avoid">{line}</li>)}</ul>}
      {recap.notes && <p className="mt-4 whitespace-pre-line text-sm print:mt-3"><strong>Notes:</strong> {recap.notes}</p>}
      {charts && <RecapCharts rows={rows} target={recap.targetFcp} />}
      {charts && <h2 className="mt-6 text-base font-semibold text-ink print:mt-0 print:break-before-page">Every dish<span className="hidden font-normal text-zinc-600 print:inline"> · {name}</span></h2>}
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${styles.tight}`} aria-label="Results by dish">
          <thead>
            <tr><th scope="col" rowSpan={2}>Dish</th><th scope="colgroup" colSpan={3} className={styles.number}>Orders</th><th scope="colgroup" colSpan={2} className={styles.number}>Sales</th><th scope="col" rowSpan={2} className={styles.number}>Food cost</th><th scope="colgroup" colSpan={2} className={styles.number}>Gross margin</th></tr>
            <tr>{["Projected", "Sold", "+/−", "Projected", "Actual", "Actual", "+/−"].map((label, i) => <th key={i} scope="col" className={styles.number}>{label}</th>)}</tr>
          </thead>
          {sections.map((section) => <tbody key={section}>
            <tr><th scope="rowgroup" colSpan={9} className="bg-zinc-100">{section}</th></tr>
            {rows.filter((row) => row.section === section).map((row) => <tr key={row.id}>
              <th scope="row">{row.title}</th><Cells projected={row.projected} actual={row.actual} target={recap.targetFcp} unplanned={row.extra} />
            </tr>)}
          </tbody>)}
          <tfoot><tr className="font-semibold"><th scope="row">Total</th><Cells projected={projected} actual={actual} target={recap.targetFcp} /></tr></tfoot>
        </table>
      </div>
      <p className="mt-3 text-xs text-zinc-700 print:mt-2 print:text-[10.5px]">Food cost is recipe cost: plates sold × plate cost at ingredient prices on {stamp(recap.lockedAt)}. {rows.some((row) => row.extra && row.cost != null) && "Items added that night use the plate cost typed in. "}It doesn’t count waste, overproduction or unrecorded comps. Gross margin is sales less that food cost, before labor and other expenses. Sales are net sales as entered, or plates sold × menu price where none was entered{rows.some((row) => (row.sold ?? 0) > 0 && row.sales == null) ? ` (${rows.every((row) => row.sales == null) ? "every dish" : rows.filter((row) => (row.sold ?? 0) > 0 && row.sales == null).map((row) => row.title).join(", ")})` : ""}.</p>
      <p className="mt-2 text-xs text-zinc-600">Results saved {stamp(recap.savedAt)}{recap.savedBy && ` by ${recap.savedBy}`}. <span className="float-right text-sm text-[#4B1F3B]"><Wordmark /></span></p>
    </section>
  </div>;
}

type Totals = ReturnType<typeof recapNumbers>["actual"];
function Cells({ projected, actual, target, unplanned }: { projected: Totals; actual: Totals; target: number; unplanned?: boolean }) {
  const cell = (value: string | null) => <td className={styles.number}>{value ?? "—"}</td>;
  const dollars = (value: number | null) => (value == null ? null : wholeDollars(value));
  return <>
    {cell(unplanned ? null : num(projected.orders))}{cell(actual.orders == null ? null : num(actual.orders))}{cell(difference(actual.orders, projected.orders, "count"))}
    {cell(unplanned ? null : dollars(projected.sales))}{cell(dollars(actual.sales))}
    <td className={styles.number}>{pct(actual.foodCost)}{actual.foodCost != null && actual.foodCost > target && <span className="ml-1 text-xs text-watch-800">over</span>}</td>
    {cell(dollars(actual.margin))}{cell(difference(actual.margin, projected.margin, "money"))}
  </>;
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="border border-zinc-300 px-2 py-1.5">
    <dt className="text-xs text-zinc-700">{label}</dt>
    <dd className="text-lg font-semibold tabular-nums text-ink">{value}</dd>
    <dd className="text-xs text-zinc-600">{detail}</dd>
  </div>;
}
