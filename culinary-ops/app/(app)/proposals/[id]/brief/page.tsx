import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PrintController } from "@/components/PrintController";
import { Wordmark } from "@/components/Brand";
import { requireUser } from "@/lib/auth/session";
import { loadProposal, roomChoices } from "@/lib/proposals/proposal-data";
import { ticketLine } from "@/lib/proposals/menu-brief";
import { buildProposalNumbers, foodMargin, missingForBrief, openItems } from "@/lib/proposals/proposal-math";
import { money, pct } from "@/lib/recipes/costing";
import { MenuMargins } from "../../MenuMargins";
import styles from "../../../custom-menus/[id]/packet/packet.module.css";

// The executive brief: what the event is, the menu and what it makes, and which numbers other
// people still owe. The full 12-section decision pack prints from ../packet.

const time12 = (t: string) => {
  if (!/^\d{2}:\d{2}$/.test(t)) return t;
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

export default async function ProposalBrief({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const loaded = await loadProposal(id);
  if (!loaded) notFound();
  const { proposal, plan, menuFood } = loaded;
  const rooms = new Map((await roomChoices()).map((r) => [r.id, r.label]));
  const n = buildProposalNumbers(plan, menuFood);
  const food = foodMargin(plan, menuFood);
  const open = openItems(plan, menuFood);
  const missing = missingForBrief(plan, { title: proposal.title, date: proposal.date, venueId: proposal.venueId }, menuFood);
  const price = ticketLine(plan)?.rate ?? null;
  const date = proposal.date?.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) ?? "Date to be set";
  const show = plan.segments.filter((s) => s.start && s.title.trim());
  const entered = n.costRows.filter((r) => !r.pending && r.amount > 0);
  const estimate = menuFood && !menuFood.complete ? " (estimate)" : "";

  return <PrintController label="Print / Save as PDF">
    <div className={`mx-auto max-w-[8.5in] ${styles.packet}`}>
      <div className="no-print mb-4"><Link href={`/proposals/${id}`} className="text-sm text-action hover:underline">Back to {proposal.title}</Link></div>
      {missing.length > 0 && <div className="no-print mb-4 border-l-2 border-watch-600 bg-watch-50 px-3 py-2 text-sm text-watch-950" role="status">
        <p className="font-semibold">Before you send this ({missing.length} to fill in)</p>
        <p>{missing.map((m) => m.text).join(" ")}</p>
      </div>}

      <article className={styles.sheet} aria-labelledby="brief-title">
        <header className="border-b-2 border-ink pb-3">
          <p className="font-mono text-xs uppercase tracking-wider text-zinc-600">Event proposal · Executive brief</p>
          <h1 id="brief-title" className="mt-1 font-display text-4xl leading-tight text-ink">{proposal.title}</h1>
          <p className="mt-1 text-sm text-zinc-700">{[date, proposal.venue?.name, plan.sponsor && `Proposed by ${plan.sponsor}`].filter(Boolean).join(" · ")}</p>
        </header>
        {plan.summary && <p className="mt-3 whitespace-pre-line text-sm">{plan.summary}</p>}
        {plan.objectives && <p className="mt-2 whitespace-pre-line text-sm"><strong>Why do it:</strong> {plan.objectives}</p>}

        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
          <Metric label="Guests" value={plan.headcount ? String(plan.headcount) : "—"} detail={plan.capacity ? `${plan.capacity} seats available` : "Paid"} />
          <Metric label="Ticket price" value={money(price)} detail="Per person" />
          <Metric label={`Food cost${estimate}`} value={food.fcp != null ? pct(food.fcp) : money(food.cost)} detail={food.fcp != null ? `${money(food.cost)} per guest at most` : "Per guest"} />
          <Metric label={`Left after food${estimate}`} value={money(food.total, 0)} detail={food.perGuest != null ? `${money(food.perGuest)} per guest${food.extras ? `, plus ${money(food.extras, 0)} from extras` : ""}` : "Needs guests, price and menu"} />
        </dl>

        <H2>Menu & margins</H2>
        {menuFood?.brief ? <MenuMargins menu={menuFood.brief} price={price} /> : <p className="text-sm text-zinc-600">Menu to come.</p>}

        {/* Kept on one page, so a total never prints away from the lines it adds up. */}
        <section className="break-inside-avoid">
        <H2>The money</H2>
        <table className={styles.table} aria-label="The money">
          <tbody>
            {n.revenueRows.filter((r) => r.total > 0).map((r) => <tr key={r.line.id}><td>{r.line.label || "Sales"}{!r.line.guaranteed && <span className="text-xs text-zinc-600"> · day-of, not guaranteed</span>}</td><td className={styles.number}>{money(r.total)}</td></tr>)}
            {entered.map((r) => <tr key={r.key}><td>{r.label}{r.basis && <span className="block text-xs text-zinc-600">{r.basis}</span>}</td><td className={styles.number}>({money(r.amount)})</td></tr>)}
            {open.costs.map((c) => <tr key={`open-${c.label}`}><td>{c.label}</td><td className={styles.number}>To come{c.owner && ` · ${c.owner}`}</td></tr>)}
          </tbody>
          <tfoot className="table-row-group"><tr><th scope="row">{open.costs.length ? "Left before the costs still to come" : "Net to the house"}</th><td className={styles.number}><strong>{money(n.net)}</strong></td></tr></tfoot>
        </table>
        {open.costs.length > 0 && <p className="mt-2 text-sm"><strong>This is not a final profit.</strong> It leaves out every line marked &ldquo;to come&rdquo;.</p>}
        {open.revenue.length > 0 && <p className="mt-1 text-sm">Sales not counted yet: {open.revenue.join(", ")}.</p>}
        </section>

        {(plan.kitchenPlan || show.length > 0) && <section>
          <H2>How we run it</H2>
          {plan.kitchenPlan && <p className="whitespace-pre-line text-sm">{plan.kitchenPlan}</p>}
          {show.length > 0 && <table className={`${styles.table} mt-2`} aria-label="Schedule"><tbody>{show.map((s) => <tr key={s.id}>
            <td className="whitespace-nowrap">{[s.start, s.end].filter(Boolean).map(time12).join("–")}</td><td>{s.title}</td><td>{(s.roomId ? rooms.get(s.roomId) : s.roomText) || ""}</td>
          </tr>)}</tbody></table>}
        </section>}
        <p className="mt-6 text-center text-xs text-zinc-500"><Wordmark /></p>
      </article>
    </div>
  </PrintController>;
}

function H2({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 mt-5 border-b border-zinc-300 pb-1 font-display text-lg font-semibold text-ink break-after-avoid">{children}</h2>;
}
function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="border border-zinc-300 p-2"><dt className="text-xs text-zinc-600">{label}</dt><dd className="font-display text-xl tabular-nums text-ink">{value}</dd><dd className="text-xs text-zinc-600">{detail}</dd></div>;
}
