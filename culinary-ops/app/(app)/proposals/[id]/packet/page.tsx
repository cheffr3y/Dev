import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PrintController } from "@/components/PrintController";
import { PrintPageRules } from "@/components/PrintSpecHeader";
import { Wordmark } from "@/components/Brand";
import { requireUser } from "@/lib/auth/session";
import { loadProposal, roomChoices } from "@/lib/proposals/proposal-data";
import { RACI_LABEL, STAGE_LABEL, documentRef, stageOf } from "@/lib/proposals/proposal";
import { breakEven, buildProposalNumbers, channelShareTotal, gate2Budget, milestoneDate, missingForGate, openItems, revenueTotal, scenarios, staffCost, staffTotals, variance } from "@/lib/proposals/proposal-math";
import { ticketLine } from "@/lib/proposals/menu-brief";
import { MenuMargins } from "../../MenuMargins";
import styles from "../../../custom-menus/[id]/packet/packet.module.css";
import pack from "./decision-pack.module.css";

const fmt = (n: number | null | undefined, digits = 2) => n == null || !Number.isFinite(n) ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
const pctf = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "—" : `${n.toFixed(1)}%`;
const dash = (s: string | number | null | undefined) => (s == null || s === "" ? "—" : s);
const longDate = (d: Date | null) => d ? d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "Date to be set";
const shortDate = (d: Date | null) => d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";
const time12 = (t: string) => {
  if (!/^\d{2}:\d{2}$/.test(t)) return t;
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

export default async function ProposalPacket({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const loaded = await loadProposal(id);
  if (!loaded) notFound();
  const { proposal, plan, menuFood } = loaded;
  const rooms = new Map((await roomChoices()).map(r => [r.id, r.label]));
  const n = buildProposalNumbers(plan, menuFood);
  const be = breakEven(plan, menuFood);
  const scen = scenarios(plan, menuFood);
  const missing = missingForGate(plan, { title: proposal.title, date: proposal.date, venueId: proposal.venueId }, n, !!menuFood);
  const staff = staffTotals(plan);
  const open = openItems(plan, menuFood);
  const ref = documentRef(proposal.date, proposal.venue?.code, plan.eventCode);
  const label = `${proposal.title} · ${longDate(proposal.date)}`;
  const revA = n.revenueRows.filter(r => r.line.guaranteed);
  const revB = n.revenueRows.filter(r => !r.line.guaranteed);

  return (
    <PrintController label="Print / Save as PDF">
      <PrintPageRules footer={`${ref} · ${proposal.title}`} />
      <div className={`mx-auto max-w-[8.5in] ${styles.packet} ${pack.pack}`}>
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <Link href={`/proposals/${id}`} className="text-sm text-action hover:underline">Back to {proposal.title}</Link>
        </div>
        {missing.length > 0 && <div className="no-print mb-4 border-l-2 border-watch-600 bg-watch-50 px-3 py-2 text-sm text-watch-950" role="status">
          <p className="font-semibold">Not ready for Gate {plan.requestedGate} yet ({missing.length} to fill in)</p>
          <p>{missing.map(m => m.text).join(" ")}</p>
        </div>}

        {/* Cover: document control + 1 · executive summary */}
        <section className={styles.sheet} aria-labelledby="proposal-title">
          <header className="border-b-2 border-ink pb-3">
            <p className="font-mono text-xs uppercase tracking-wider text-zinc-600">Formal decision pack · Gate {plan.requestedGate} · {STAGE_LABEL[stageOf(proposal.stage)]}</p>
            <h1 id="proposal-title" className="mt-1 font-display text-4xl leading-tight text-ink">{proposal.title}</h1>
            <p className="mt-1 text-sm text-zinc-700">{[longDate(proposal.date), proposal.venue?.name, plan.headcountNote || (plan.headcount ? `${plan.headcount} guests` : null)].filter(Boolean).join(" · ")}</p>
          </header>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3 print:grid-cols-3">
            <KV k="Reference" v={ref} /><KV k="Lead sponsor" v={dash(plan.sponsor)} /><KV k="Department" v={dash(plan.department)} />
            <KV k="Property" v={dash(proposal.venue?.name)} /><KV k="Requested gate" v={plan.requestedGate === 1 ? "Gate 1: Concept & marketing test" : "Gate 2: Full execution"} /><KV k="Prepared" v={shortDate(proposal.updatedAt)} />
          </dl>

          <H2 n="1.0" title="Executive summary & decision request" />
          <p className="whitespace-pre-line text-sm">{plan.summary || "—"}</p>
          {plan.successMetric && <p className="mt-2 text-sm"><strong>Primary success metric:</strong> {plan.successMetric}</p>}
          <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
            <Metric label="Target headcount" value={plan.headcount ? String(plan.headcount) : "—"} detail="paid guests" />
            <Metric label="Projected gross" value={fmt(n.gross, 0)} detail={`${pctf(n.guaranteedPct)} pre-sold`} />
            <Metric label="Direct event cost" value={`(${fmt(n.totalCost, 0)})`} detail={open.costs.length ? "Entered so far; not final" : "Food, labor & opex"} />
            <Metric label="Net contribution" value={fmt(n.net, 0)} detail={`${pctf(n.margin)} margin${open.costs.length ? " · before costs to come" : ""}`} />
          </dl>
          <div className="mt-3 break-inside-avoid border border-zinc-300 p-3 text-sm">
            <p className="font-semibold">Request for committee authorization</p>
            <p className="mt-1"><strong>Gate 1 · Concept & marketing test:</strong> {plan.gate1Budget != null ? `releases up to ${fmt(plan.gate1Budget, 0)} for promotion, creative and presale.` : "budget for promotion, creative and presale not set yet."}</p>
            <p className="mt-1"><strong>Gate 2 · Full execution:</strong> authorizes procurement, contracts, deposits{plan.maxExposure != null ? ` (non-refundable exposure capped at ${fmt(plan.maxExposure, 0)})` : ""} and the {fmt(gate2Budget(n), 0)} operating budget.</p>
          </div>
        </section>

        {/* 2 · rationale, 3 · run of show. A numbered section that doesn't fit moves to the next page whole. */}
        <section className={`${styles.sheet} ${styles.nextSheet}`}>
          <SheetHead label={label} />
          <H2 n="2.0" title="Why this event: strategy & campus synergy" />
          <p className="whitespace-pre-line text-sm">{plan.objectives || "—"}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 text-sm"><KV k="Synergy category" v={dash(plan.synergyCategory)} /><KV k="Repeat status" v={dash(plan.repeatStatus)} /></dl>
          {plan.repeatNotes && <p className="mt-2 whitespace-pre-line text-sm">{plan.repeatNotes}</p>}
          {plan.synergy.length > 0 && <Table label="Property synergy" heads={["Property / facility", "Role in the event", "Disruption", "Secondary revenue"]}
            rows={plan.synergy.map(s => [s.facility, s.role, s.disruption, s.secondary].map(dash))} />}

          <section className={pack.keep}>
          <H2 n="3.0" title="Run of show" />
          <p className="text-sm text-zinc-600">{longDate(proposal.date)}</p>
          <Table label="Run of show" heads={["Time", "What", "Where", "Food from", "Who"]}
            rows={plan.segments.map(s => [
              <span key="t" className="whitespace-nowrap">{[s.start, s.end].filter(Boolean).map(time12).join("–") || "—"}</span>,
              <span key="w">{s.title || "—"}{s.notes && <span className="block text-xs text-zinc-600">{s.notes}</span>}</span>,
              (s.roomId ? rooms.get(s.roomId) : s.roomText) || "—",
              s.kitchenId ? rooms.get(s.kitchenId) ?? "—" : "—",
              [s.audience, s.guests != null ? `${s.guests} guests` : null].filter(Boolean).join(" · ") || "—",
            ])} />
          <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 print:grid-cols-2">
            <div><p className="font-semibold">Dietary & ADA</p><p className="whitespace-pre-line">{plan.dietary || "—"}</p></div>
            <div><p className="font-semibold">Seating plan</p><p className="whitespace-pre-line">{plan.seating || "—"}</p></div>
          </div>
          </section>
        </section>

        {/* 4 · revenue, 5 · costs & scenarios */}
        <section className={`${styles.sheet} ${styles.nextSheet}`}>
          <SheetHead label={label} />
          <H2 n="4.0" title="Revenue: pre-sold vs day-of" />
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Revenue">
              <thead><tr><th>Stream</th><th>Basis</th><th className={styles.number}>Units</th><th className={styles.number}>Rate</th><th className={styles.number}>Total</th></tr></thead>
              {[["Category A · Pre-sold & contracted", revA], ["Category B · Day-of (speculative)", revB]].map(([title, rows]) => (rows as typeof revA).length > 0 && <tbody key={title as string}>
                <tr><th colSpan={5} className="bg-zinc-100">{title as string}</th></tr>
                {(rows as typeof revA).map(({ line }) => <tr key={line.id}><td>{line.label || "—"}{!line.scales && <span className="block text-xs text-zinc-600">Fixed: doesn&apos;t move with attendance</span>}</td><td>{dash(line.basis)}</td><td className={styles.number}>{dash(line.units)}</td><td className={styles.number}>{fmt(line.rate)}</td><td className={styles.number}>{fmt(revenueTotal(line))}</td></tr>)}
              </tbody>)}
              <tfoot><tr><th colSpan={4}>Projected gross ({pctf(n.guaranteedPct)} pre-sold)</th><td className={styles.number}><strong>{fmt(n.gross)}</strong></td></tr></tfoot>
            </table>
          </div>
          {n.guaranteedCoversCost === false && <p className="mt-2 text-sm"><strong>Note:</strong> pre-sold revenue ({fmt(n.guaranteed, 0)}) does not cover total direct cost ({fmt(n.totalCost, 0)}).</p>}

          <section className={pack.keep}>
          <H2 n="5.0" title="Costs, scenarios & downside" />
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Costs">
              <thead><tr><th>Expense</th><th>Basis</th><th className={styles.number}>% of revenue</th><th className={styles.number}>Amount</th></tr></thead>
              <tbody>{n.costRows.map(r => <tr key={r.key}><td>{r.label}</td><td>{dash(r.basis)}</td><td className={styles.number}>{pctf(n.gross > 0 && !r.pending ? (r.amount / n.gross) * 100 : null)}</td><td className={styles.number}>{r.pending ? "To come" : `(${fmt(r.amount)})`}</td></tr>)}</tbody>
              <tfoot>
                <tr><th colSpan={2}>Total direct event cost</th><td className={styles.number}>{pctf(n.gross > 0 ? (n.totalCost / n.gross) * 100 : null)}</td><td className={styles.number}>({fmt(n.totalCost)})</td></tr>
                <tr><th colSpan={2}>Net event contribution</th><td className={styles.number}>{pctf(n.margin)}</td><td className={styles.number}><strong>{fmt(n.net)}</strong></td></tr>
              </tfoot>
            </table>
          </div>
          {open.costs.length > 0 && <p className="mt-2 border-l-2 border-watch-600 bg-watch-50 px-2 py-1.5 text-sm text-watch-950"><strong>Not final.</strong> Still to come: {open.costs.map(c => c.owner ? `${c.label} (${c.owner})` : c.label).join(", ")}. Net, break-even and the scenarios leave these out.</p>}
          {n.foodEstimate && <p className="mt-1 text-xs">Food cost is an estimate: some dishes on {menuFood?.name} are not fully costed.</p>}
          <p className="mt-3 text-sm"><strong>Break-even:</strong> {be.guests != null ? `${be.guests} paid guests (${fmt(be.gross, 0)} gross)` : be.reason}</p>
          <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
            {scen.map(s => <div key={s.key} className={`break-inside-avoid border p-2 ${s.key === "target" ? "border-ink" : "border-zinc-300"}`}>
              <p className="font-semibold">{s.label}</p><p className="text-xs text-zinc-600">{s.capped ? "capped at capacity" : s.note}</p>
              <p className="mt-1">{s.guests} paid guests</p><p>Gross {fmt(s.gross, 0)}</p><p>Cost ({fmt(s.cost, 0)})</p>
              <p className="font-semibold">Net {fmt(s.net, 0)} ({pctf(s.margin)})</p>
            </div>)}
          </div>
          <p className="mt-2 text-xs text-zinc-600">Scenarios move ticket and bar lines, per-guest costs, food and %-of-revenue fees with paid guests; flat costs, sponsorships and staffing stay put.</p>
          {plan.maxExposure != null && <p className="mt-2 text-sm"><strong>Maximum money at risk</strong> if nothing sells (non-refundable deposits): ({fmt(plan.maxExposure, 0)})</p>}
          </section>
        </section>

        {menuFood?.brief && menuFood.brief.sections.length > 0 && <section className={`${styles.sheet} ${styles.nextSheet}`}>
          <SheetHead label={label} />
          <H2 n="5.1" title="Menu & margins" />
          <div className={pack.menu}><MenuMargins menu={menuFood.brief} price={ticketLine(plan)?.rate ?? null} /></div>
        </section>}

        {/* 6 · logistics, 7 · RACI */}
        <section className={`${styles.sheet} ${styles.nextSheet}`}>
          <SheetHead label={label} />
          <H2 n="6.0" title="Logistics & feasibility" />
          <p className="font-semibold text-sm">Kitchen plan</p>
          <p className="whitespace-pre-line text-sm">{plan.kitchenPlan || "—"}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3 print:grid-cols-3">
            <KV k="Kitchen load" v={dash(plan.kitchenLoad)} /><KV k="Hot boxes / warmers" v={dash(plan.warmers)} /><KV k="Weather call" v={dash(plan.weatherTrigger)} />
            <KV k="Backup location" v={dash(plan.backupLocation)} /><KV k="Parking" v={dash(plan.parking)} /><KV k="Sound curfew" v={dash(plan.soundCurfew)} />
            <KV k="Restrooms" v={dash(plan.restrooms)} />
          </dl>
          {plan.weatherPlan && <p className="mt-2 whitespace-pre-line text-sm"><strong>Weather plan:</strong> {plan.weatherPlan}</p>}

          <section className={pack.keep}>
          <H2 n="7.0" title="Staffing & accountability (RACI)" />
          <Table label="Staffing" heads={["Team", "Lead", "RACI", "People", "Hours", plan.fringePct != null ? `Loaded cost (incl. ${plan.fringePct}% fringe)` : "Loaded cost"]} numeric={[3, 4, 5]}
            rows={plan.staff.map(s => [dash(s.unit), dash(s.lead), `${RACI_LABEL[s.raci]} (${s.raci})`, dash(s.headcount), dash(s.hours), s.rate == null ? "Salaried" : fmt(staffCost(s, plan.fringePct))])}
            foot={["Total", "", "", staff.headcount, staff.hours, fmt(n.labor)]} />
          </section>
        </section>

        {/* 8 · marketing, 9 · risks */}
        <section className={`${styles.sheet} ${styles.nextSheet}`}>
          <SheetHead label={label} />
          <H2 n="8.0" title="Marketing & presale checkpoints" />
          <Table label="Milestones" heads={["When", "Date", "Checkpoint", "Tickets needed"]} numeric={[3]}
            rows={[...plan.milestones].sort((a, b) => (b.daysOut ?? 0) - (a.daysOut ?? 0)).map(m => [m.daysOut != null ? `T − ${m.daysOut} days` : "—", shortDate(milestoneDate(proposal.date, m.daysOut)), <span key="t">{m.title || "—"}{m.detail && <span className="block text-xs text-zinc-600">{m.detail}</span>}</span>, dash(m.ticketTarget)])} />
          {plan.channels.length > 0 && <p className="mt-2 text-sm"><strong>Expected sales by channel:</strong> {plan.channels.map(c => `${c.channel || "—"} ${c.share != null ? `${c.share}%` : ""}`.trim()).join(" · ")}{plan.channels.some(c => c.share != null) && Math.round(channelShareTotal(plan)) !== 100 ? ` (adds to ${channelShareTotal(plan)}%)` : ""}</p>}

          <section className={pack.keep}>
          <H2 n="9.0" title="Risks & hard go / no-go triggers" />
          <Table label="Risks" heads={["Risk", "Likelihood / impact", "Mitigation", "Owner", "Abort trigger"]}
            rows={plan.risks.map(r => [dash(r.risk), `${r.likelihood} / ${r.impact}`, dash(r.mitigation), dash(r.owner), dash(r.trigger)])} />
          </section>
        </section>

        {/* 10–11 · gates, 12 · reconciliation */}
        <section className={`${styles.sheet} ${styles.nextSheet}`}>
          <SheetHead label={label} />
          <H2 n="10–11" title="Two-stage approval & signatures" />
          {[1, 2].map(gate => <div key={gate} className="mt-3 break-inside-avoid">
            <p className="text-sm font-semibold">{gate === 1 ? `Stage-Gate 1 · Development budget & marketing launch · max spend ${fmt(plan.gate1Budget, 0)}` : `Stage-Gate 2 · Binding execution · total budget ${fmt(gate2Budget(n), 0)}`}</p>
            <p className="text-xs text-zinc-600">{gate === 1 ? "Releases announcements, presale and conditional holds. No binding non-refundable production contracts." : "Only after the presale checkpoint is met. Releases purchasing, vendor contracts, rentals and staff scheduling."}</p>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4">
              {plan.signoffs.filter(s => s.gate === gate).map(s => <div key={s.id} className="border-t border-zinc-400 pt-1 text-xs">
                <p className="font-semibold">{s.role || "—"}</p><p>{s.name || " "}</p>
                <p>{s.status === "pending" ? "Signature: ______________" : `${s.status[0].toUpperCase()}${s.status.slice(1)}${s.date ? ` · ${s.date}` : ""}`}</p>
              </div>)}
            </div>
          </div>)}

          <section className={pack.keep}>
          <H2 n="12.0" title="After the event: reconciliation (T + 7 days)" />
          <Table label="Reconciliation" heads={["Measure", "Budget", "Actual", "Variance"]} numeric={[1, 2, 3]}
            rows={[
              ["Paid attendance", String(n.headcount), dash(plan.actualGuests), varianceCell(n.headcount, plan.actualGuests, false)],
              ["Gross revenue", fmt(n.gross), fmt(plan.actualRevenue), varianceCell(n.gross, plan.actualRevenue, true)],
              ["Direct cost", fmt(n.totalCost), fmt(plan.actualCost), varianceCell(n.totalCost, plan.actualCost, true)],
              ["Net contribution", fmt(n.net), plan.actualRevenue != null && plan.actualCost != null ? fmt(plan.actualRevenue - plan.actualCost) : "—", plan.actualRevenue != null && plan.actualCost != null ? varianceCell(n.net, plan.actualRevenue - plan.actualCost, true) : "—"],
              ["Guest NPS", dash(plan.targetNps), dash(plan.actualNps), plan.targetNps != null && plan.actualNps != null ? String(plan.actualNps - plan.targetNps) : "—"],
            ]} />
          {plan.varianceNotes && <p className="mt-2 whitespace-pre-line text-sm"><strong>Variance notes:</strong> {plan.varianceNotes}</p>}
          {plan.feedback && <p className="mt-2 whitespace-pre-line text-sm"><strong>Guest feedback:</strong> {plan.feedback}</p>}
          <p className="mt-2 text-sm"><strong>Recommendation:</strong> {{ "": "To be decided after the event (Repeat / Modify / Retire).", repeat: "REPEAT: make it a recurring event.", modify: "MODIFY: repeat with changes.", retire: "RETIRE." }[plan.recommendation]}{plan.recommendationNotes && ` ${plan.recommendationNotes}`}</p>
          <p className="mt-8 text-center text-xs text-zinc-500"><span className="print:hidden">{ref} · </span><Wordmark /></p>
          </section>
        </section>
      </div>
    </PrintController>
  );
}

function varianceCell(budget: number, actual: number | null, money: boolean) {
  const v = variance(budget, actual);
  if (!v) return "—";
  const sign = v.diff >= 0 ? "+" : "−";
  return `${sign}${money ? fmt(Math.abs(v.diff), 0) : Math.abs(v.diff)}${v.pct != null ? ` (${sign}${Math.abs(v.pct).toFixed(1)}%)` : ""}`;
}

function H2({ n, title }: { n: string; title: string }) {
  return <h2 className="mb-2 mt-5 flex items-baseline gap-2 border-b border-zinc-300 pb-1 font-display text-lg font-semibold text-ink break-after-avoid"><span className="font-mono text-xs text-zinc-500">{n}</span>{title}</h2>;
}
function SheetHead({ label }: { label: string }) {
  return <p className="border-b border-zinc-300 pb-1 font-mono text-[11px] uppercase tracking-wider text-zinc-500">{label}</p>;
}
function KV({ k, v }: { k: string; v: ReactNode }) {
  return <div><dt className="text-xs text-zinc-500">{k}</dt><dd>{v}</dd></div>;
}
function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="border border-zinc-300 p-2"><dt className="text-xs text-zinc-600">{label}</dt><dd className="font-display text-xl tabular-nums text-ink">{value}</dd><dd className="text-xs text-zinc-600">{detail}</dd></div>;
}
function Table({ label, heads, rows, foot, numeric = [] }: { label: string; heads: string[]; rows: ReactNode[][]; foot?: ReactNode[]; numeric?: number[] }) {
  const cls = (i: number) => (numeric.includes(i) ? styles.number : undefined);
  return <div className={styles.tableWrap}><table className={styles.table} aria-label={label}>
    <thead><tr>{heads.map((h, i) => <th key={h} scope="col" className={cls(i)}>{h}</th>)}</tr></thead>
    <tbody>{rows.length ? rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={cls(j)}>{c}</td>)}</tr>) : <tr><td colSpan={heads.length} className="text-zinc-500">None listed.</td></tr>}</tbody>
    {foot && <tfoot><tr>{foot.map((c, j) => <th key={j} className={cls(j)}>{c}</th>)}</tr></tfoot>}
  </table></div>;
}
