"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Card, Field, DateInput, Input, Select, Textarea, cn } from "@/components/ui";
import { SaveStatus, type SaveState } from "@/components/SaveStatus";
import {
  EXPENSE_KINDS, LEVELS, PROPOSAL_STAGES, RACI, RACI_LABEL, RECOMMENDATIONS, SIGNOFF_STATUSES, STAGE_LABEL, documentRef, newId,
  type ProposalPlan, type ProposalStage,
} from "@/lib/proposals/proposal";
import { breakEven, buildProposalNumbers, channelShareTotal, gate2Budget, foodMargin, milestoneDate, missingForBrief, missingForGate, openItems, revenueTotal, scenarios, staffCost, staffTotals, variance, type MenuFood } from "@/lib/proposals/proposal-math";
import { applyMenu, menuDiffers, ticketLine, withTicket } from "@/lib/proposals/menu-brief";
import { saveProposal } from "../actions";
import { MenuMargins } from "../MenuMargins";

type Header = { title: string; date: string; venueId: string; stage: ProposalStage; customMenuId: string };
type Option = { id: string; label: string; code?: string };

const SECTIONS = [
  ["control", "Document control"], ["summary", "1 · Executive summary"], ["rationale", "2 · Why this event"],
  ["show", "3 · Run of show"], ["revenue", "4 · Revenue"], ["costs", "5 · Costs & scenarios"],
  ["logistics", "6 · Logistics"], ["staff", "7 · Staffing (RACI)"], ["marketing", "8 · Marketing & presale"],
  ["risks", "9 · Risks & go / no-go"], ["gates", "10–11 · Approval gates"], ["recon", "12 · After the event"],
] as const;

// The chef's own parts of the proposal; everything else lives in the full pack.
const BRIEF_SECTIONS = [["brief-event", "The event"], ["brief-menu", "Menu & margins"], ["brief-costs", "Other costs"], ["brief-night", "The night"]] as const;

const fmt = (n: number | null | undefined, digits = 0) => n == null || !Number.isFinite(n) ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
const pctf = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "—" : `${n.toFixed(1)}%`;
const numOrNull = (value: string) => value.trim() === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const dateLabel = (d: Date | null) => d ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "—";

export function ProposalEditor({ id, initialRevision, initialHeader, initialPlan, venues, rooms, menus, menuFoodById, canEdit, eventLink }: {
  id: string;
  initialRevision: number;
  initialHeader: Header;
  initialPlan: ProposalPlan;
  venues: Option[];
  rooms: Option[];
  menus: Option[];
  menuFoodById: Record<string, MenuFood>;
  canEdit: boolean;
  eventLink: ReactNode;
}) {
  const [header, setHeader] = useState(initialHeader);
  const [plan, setPlan] = useState(initialPlan);
  const [revision, setRevision] = useState(initialRevision);
  const [state, setState] = useState<SaveState>("idle");
  const [message, setMessage] = useState<string>();
  const [view, setView] = useState<"brief" | "full">("brief");
  const full = view === "full";
  const dirty = state === "unsaved" || state === "error";
  const saving = useRef(false);

  const touch = () => setState(s => (s === "conflict" ? s : "unsaved"));
  const setH = <K extends keyof Header>(key: K, value: Header[K]) => { setHeader(h => ({ ...h, [key]: value })); touch(); };
  const set = <K extends keyof ProposalPlan>(key: K, value: ProposalPlan[K]) => { setPlan(p => ({ ...p, [key]: value })); touch(); };

  const save = async () => {
    if (!canEdit || saving.current || state === "conflict") return;
    saving.current = true;
    setState("saving");
    setMessage(undefined);
    try {
      const result = await saveProposal(id, revision, header, plan);
      if ("error" in result && result.error) {
        setState(result.conflict ? "conflict" : "error");
        setMessage(result.error);
      } else if ("revision" in result) {
        setRevision(result.revision!);
        setState("saved");
      }
    } catch {
      setState("error");
    } finally {
      saving.current = false;
    }
  };

  // ⌘S / Ctrl+S saves; leaving with unsaved changes asks first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); } };
    const onLeave = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("beforeunload", onLeave); };
  });

  const menu = header.customMenuId ? menuFoodById[header.customMenuId] ?? null : null;
  const numbers = useMemo(() => buildProposalNumbers(plan, menu), [plan, menu]);
  const be = useMemo(() => breakEven(plan, menu), [plan, menu]);
  const scen = useMemo(() => scenarios(plan, menu), [plan, menu]);
  const eventDate = header.date ? new Date(`${header.date}T00:00:00Z`) : null;
  const facts = { title: header.title, date: eventDate, venueId: header.venueId || null };
  const missing = full ? missingForGate(plan, facts, numbers, !!menu) : missingForBrief(plan, facts, menu);
  const open = openItems(plan, menu);
  const food = foodMargin(plan, menu);
  const ticket = ticketLine(plan);
  const notFinal = open.costs.length > 0;
  const venueCode = venues.find(v => v.id === header.venueId)?.code;
  const ro = !canEdit;

  const editPlan = (next: ProposalPlan) => { setPlan(next); touch(); };
  // Attaching a menu fills in guests and price where they're still blank; it never replaces an entry.
  const pickMenu = (menuId: string) => {
    setH("customMenuId", menuId);
    const brief = menuFoodById[menuId]?.brief;
    if (brief) editPlan(applyMenu(plan, brief));
  };
  const menuSelect = <Select value={header.customMenuId} onChange={e => pickMenu(e.target.value)} disabled={ro}>
    <option value="">No menu linked</option>
    {menus.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
  </Select>;

  const expenseRows = (
            <Rows
              ro={ro} rows={plan.expenses} onChange={v => set("expenses", v)} reorder
              make={() => ({ id: newId("exp"), label: "", basis: "", owner: "", kind: "fixed" as const, amount: null })}
              heads={["Expense", "Who has it", "How it's charged", "Amount", "Total"]}
              render={(r, u) => {
                const total = numbers.costRows.find(c => c.key === r.id)?.amount ?? 0;
                return [
                  <div key="l" className="min-w-[12rem] space-y-1"><Input aria-label="Expense" value={r.label} onChange={e => u({ label: e.target.value })} disabled={ro} /><Input aria-label="Basis" value={r.basis} onChange={e => u({ basis: e.target.value })} disabled={ro} placeholder="Basis / formula" /></div>,
                  <Input key="o" aria-label="Who has it" value={r.owner} onChange={e => u({ owner: e.target.value })} disabled={ro} placeholder="Name or role" className="min-w-[8rem]" />,
                  <Select key="k" className="min-w-[9.5rem]" aria-label="How it's charged" value={r.kind} onChange={e => u({ kind: e.target.value as (typeof EXPENSE_KINDS)[number] })} disabled={ro}>
                    <option value="fixed">Flat $</option><option value="per-guest">$ per paid guest</option><option value="pct-revenue">% of gross revenue</option>
                  </Select>,
                  <NumberInput key="a" aria-label="Amount" value={r.amount} onChange={v => u({ amount: v })} disabled={ro} step="0.01" placeholder={r.kind === "pct-revenue" ? "%" : "$"} />,
                  <span key="t" className={r.amount == null ? "text-xs text-watch-800" : "tabular-nums"}>{r.amount == null ? "To come" : fmt(total, 2)}</span>,
                ];
              }}
            />
  );
  const showRows = (
          <Rows
            ro={ro} rows={plan.segments} onChange={v => set("segments", v)} reorder
            make={() => ({ id: newId("seg"), start: "", end: "", title: "", roomId: "", roomText: "", kitchenId: "", audience: "", guests: null, notes: "" })}
            heads={["Time", "What", "Where / food from", "Who"]}
            render={(r, u) => [
              <div key="t" className="flex min-w-[9rem] gap-1"><Input aria-label="Start" type="time" value={r.start} onChange={e => u({ start: e.target.value })} disabled={ro} /><Input aria-label="End" type="time" value={r.end} onChange={e => u({ end: e.target.value })} disabled={ro} /></div>,
              <div key="w" className="min-w-[12rem] space-y-1"><Input aria-label="Title" value={r.title} onChange={e => u({ title: e.target.value })} disabled={ro} placeholder="Seated dinner" /><Textarea aria-label="Notes" rows={2} value={r.notes} onChange={e => u({ notes: e.target.value })} disabled={ro} placeholder="Notes" /></div>,
              <div key="r" className="min-w-[11rem] space-y-1">
                <Select aria-label="Room" value={r.roomId} onChange={e => u({ roomId: e.target.value })} disabled={ro}>
                  <option value="">Room: type below</option>
                  {rooms.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </Select>
                {!r.roomId && <Input aria-label="Room (free text)" value={r.roomText} onChange={e => u({ roomText: e.target.value })} disabled={ro} placeholder="Offsite / other" />}
                <Select aria-label="Food from" value={r.kitchenId} onChange={e => u({ kitchenId: e.target.value })} disabled={ro}>
                  <option value="">No food / n.a.</option>
                  {rooms.map(o => <option key={o.id} value={o.id}>Food from {o.label}</option>)}
                </Select>
              </div>,
              <div key="a" className="min-w-[8rem] space-y-1"><Input aria-label="Audience" value={r.audience} onChange={e => u({ audience: e.target.value })} disabled={ro} placeholder="Ticketed" /><NumberInput aria-label="Guests" value={r.guests} onChange={v => u({ guests: v })} disabled={ro} placeholder="Guests" /></div>,
            ]}
          />
  );

  return (
    <div className="lg:grid lg:grid-cols-[1fr_17rem] lg:gap-6">
      <div className="min-w-0 space-y-6">
        {/* Sticky save bar */}
        <div className="no-print sticky top-[var(--top-bar)] z-20 -mx-1 flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-porcelain/95 px-1 py-2 backdrop-blur">
          <SaveStatus state={state} message={message} onRetry={state === "error" ? save : undefined} />
          <div className="flex flex-wrap items-center gap-2">
            {eventLink}
            <Link href={`/proposals/${id}/brief`} className={cn("text-sm font-medium text-action hover:underline", dirty && "pointer-events-none opacity-50")} aria-disabled={dirty} title={dirty ? "Save first" : undefined}>Print executive brief</Link>
            <Link href={`/proposals/${id}/packet`} className={cn("text-sm text-action hover:underline", dirty && "pointer-events-none opacity-50")} aria-disabled={dirty} title={dirty ? "Save first" : undefined}>Print full pack</Link>
            {canEdit && <Button type="button" onClick={save} disabled={state === "saving" || state === "conflict" || state === "idle" || state === "saved"}>Save</Button>}
          </div>
        </div>

        <div role="group" aria-label="Proposal view" className="no-print flex flex-wrap items-center gap-3">
          <div className="flex gap-1 rounded-lg border border-hairline p-1 text-sm">
            {([["brief", "Chef's proposal"], ["full", "Full decision pack"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
              className={cn("rounded-md px-3 py-1.5", view === key ? "bg-primary/20 font-medium text-ink" : "text-zinc-500 hover:text-ink")}>{label}</button>)}
          </div>
          <p className="text-xs text-zinc-500">{full ? "All 12 sections of the Foxtown template, for a gate review." : "Just the parts you own. The rest waits in the full decision pack."}</p>
        </div>

        {!full && <>
          <Section id="brief-event" title="The event" hint="What it is and why it's worth doing, in a few sentences.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Event title"><Input value={header.title} onChange={e => setH("title", e.target.value)} disabled={ro} maxLength={200} /></Field>
              <Field label="Proposed by"><Input value={plan.sponsor} onChange={e => set("sponsor", e.target.value)} disabled={ro} placeholder="Jeff, Chef" /></Field>
              <Field label="Date"><DateInput value={header.date} onChange={e => setH("date", e.target.value)} disabled={ro} /></Field>
              <Field label="Property">
                <Select value={header.venueId} onChange={e => setH("venueId", e.target.value)} disabled={ro}>
                  <option value="">Choose…</option>
                  {venues.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                </Select>
              </Field>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="What it is"><Textarea rows={4} value={plan.summary} onChange={e => set("summary", e.target.value)} disabled={ro} placeholder="A ticketed Valentine's dinner: relish tray, rolls and salad for the table, choice of entree and dessert." /></Field>
              <Field label="Why do it (optional)"><Textarea rows={4} value={plan.objectives} onChange={e => set("objectives", e.target.value)} disabled={ro} placeholder="Fill a slow February night; every seat is paid before we order." /></Field>
            </div>
          </Section>

          <Section id="brief-menu" title="Menu & margins" hint="Attach the Custom Menu the cooks will use. Its dishes and food cost come straight from there and stay current.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Menu">{menuSelect}</Field>
              <Field label="Guests"><NumberInput value={plan.headcount} onChange={v => editPlan(withTicket(plan, { guests: v }))} disabled={ro} /></Field>
              <Field label="Ticket price ($)"><NumberInput value={ticket?.rate ?? null} onChange={v => editPlan(withTicket(plan, { price: v }))} disabled={ro} step="0.01" /></Field>
            </div>
            {menu?.brief && menuDiffers(plan, menu.brief) && <p className="mt-2 text-sm text-watch-800">
              The menu says {[menu.brief.guestCount > 0 && `${menu.brief.guestCount} guests`, menu.brief.pricePerGuest && menu.brief.style !== "A_LA_CARTE" && `${fmt(menu.brief.pricePerGuest, 2)} a person`].filter(Boolean).join(" at ")}.
              {canEdit && <button type="button" className="ml-2 text-action underline" onClick={() => editPlan(applyMenu(plan, menu.brief!, true))}>Use the menu&apos;s numbers</button>}
            </p>}
            {menu?.brief?.suggestedPrice != null && (ticket?.rate == null || ticket.rate < menu.brief.suggestedPrice) && <p className="mt-2 text-sm text-zinc-600">
              Charge at least <strong>${menu.brief.suggestedPrice}</strong>{menu.complete ? "" : " (estimate)"} to hold {pctf(menu.brief.targetFcp)} food cost.
              {canEdit && <button type="button" className="ml-2 text-action underline" onClick={() => editPlan(withTicket(plan, { price: menu.brief!.suggestedPrice }))}>Use ${menu.brief.suggestedPrice}</button>}
            </p>}
            {!menu && <p className="mt-3 text-sm text-zinc-600">No menu attached. <Link href="/custom-menus" className="text-action underline">Build one in Custom Menus</Link>, then pick it here.</p>}
            {menu && menu.costPerGuest == null && <p className="mt-2 text-sm text-watch-800">{menu.brief?.style === "A_LA_CARTE" ? "This menu is priced by the dish, so it has no food cost per guest." : "This menu has no food cost per guest yet. Finish costing it first."}</p>}
            {menu?.brief && <>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm lg:grid-cols-4">
                <Stat label={`Food cost per guest${menu.complete ? "" : " (estimate)"}`} value={fmt(food.cost, 2)} detail={menu.brief.lowCost != null && food.cost != null && food.cost - menu.brief.lowCost > 0.005 ? `Costliest picks; as low as ${fmt(menu.brief.lowCost, 2)}` : undefined} />
                <Stat label="Food cost %" value={pctf(food.fcp)} detail={`Target ${pctf(menu.brief.targetFcp)}`} />
                <Stat label="Left per guest" value={fmt(food.perGuest, 2)} detail="After food" />
                <Stat label="Left in total" value={fmt(food.total)} detail={food.extras ? `Includes ${fmt(food.extras)} from extras` : "After food"} />
              </dl>
              <div className="mt-4"><MenuMargins menu={menu.brief} price={ticket?.rate ?? null} /></div>
              <p className="mt-3 flex flex-wrap gap-4 text-sm"><Link href={`/custom-menus/${header.customMenuId}`} className="text-action hover:underline">Open the menu →</Link><Link href={`/custom-menus/${header.customMenuId}/packet?copy=kitchen`} className="text-action hover:underline">Cooks&apos; packet →</Link></p>
            </>}
          </Section>

          <Section id="brief-costs" title="Other costs" hint="Fill in only what you know. A blank amount prints as still to come from whoever has it, never as $0. Enter 0 if there's no cost, or remove the row if it doesn't apply.">
            {expenseRows}
            {open.costs.some(c => c.label === "Labor") && <p className="mt-2 text-sm text-zinc-600">Labor is still to come too. <button type="button" className="text-action underline" onClick={() => setView("full")}>Add hours under Staffing in the full pack</button>.</p>}
          </Section>

          <Section id="brief-night" title="The night" hint="How the kitchen will run it. The schedule is optional; only rows with a time print on the brief.">
            <Field label="Kitchen plan"><Textarea rows={3} value={plan.kitchenPlan} onChange={e => set("kitchenPlan", e.target.value)} disabled={ro} placeholder="Two seatings, 50 covers each. Salads pre-set, entrees plated to order from the main line." /></Field>
            <details className="mt-4" open={plan.segments.some(s => s.start) || undefined}><summary className="cursor-pointer text-sm font-medium text-action">Schedule (optional)</summary><div className="mt-2">{showRows}</div></details>
          </Section>
        </>}

        {full && <>
        <Section id="control" title="Document control" hint="The top block of the Word template.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Event title"><Input value={header.title} onChange={e => setH("title", e.target.value)} disabled={ro} maxLength={200} /></Field>
            <Field label="Date"><DateInput value={header.date} onChange={e => setH("date", e.target.value)} disabled={ro} /></Field>
            <Field label="Target property">
              <Select value={header.venueId} onChange={e => setH("venueId", e.target.value)} disabled={ro}>
                <option value="">Choose…</option>
                {venues.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="Lead sponsor" hint="Name, title"><Input value={plan.sponsor} onChange={e => set("sponsor", e.target.value)} disabled={ro} placeholder="Jeff, Chef" /></Field>
            <Field label="Department"><Input value={plan.department} onChange={e => set("department", e.target.value)} disabled={ro} placeholder="Culinary" list="proposal-departments" /></Field>
            <datalist id="proposal-departments"><option value="Banquets" /><option value="Marketing" /><option value="Culinary" /></datalist>
            <Field label="Event code" hint={documentRef(eventDate, venueCode, plan.eventCode)}><Input value={plan.eventCode} onChange={e => set("eventCode", e.target.value)} disabled={ro} maxLength={20} placeholder="SWEET" /></Field>
            <Field label="Requested gate">
              <Select value={plan.requestedGate} onChange={e => set("requestedGate", Number(e.target.value) as 1 | 2)} disabled={ro}>
                <option value={1}>Gate 1 · Concept</option>
                <option value={2}>Gate 2 · Execution</option>
              </Select>
            </Field>
            <Field label="Stage">
              <Select value={header.stage} onChange={e => setH("stage", e.target.value as ProposalStage)} disabled={ro}>
                {PROPOSAL_STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
              </Select>
            </Field>
          </div>
        </Section>

        <Section id="summary" title="1 · Executive summary & decision request" hint="Why, where, what we're asking for, and the one number that says it worked. The template caps the narrative at 200 words.">
          <Field label={`Narrative (${words(plan.summary)} / 200 words)`}>
            <Textarea rows={5} value={plan.summary} onChange={e => set("summary", e.target.value)} disabled={ro} className={words(plan.summary) > 200 ? "border-watch-600" : undefined} />
          </Field>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Primary success metric"><Input value={plan.successMetric} onChange={e => set("successMetric", e.target.value)} disabled={ro} placeholder="Sell out 50 dinner seats" /></Field>
            <Field label="Target paid guests"><NumberInput value={plan.headcount} onChange={v => editPlan(withTicket(plan, { guests: v }))} disabled={ro} /></Field>
            <Field label="Sellable capacity" hint="Caps the upside scenario"><NumberInput value={plan.capacity} onChange={v => set("capacity", v)} disabled={ro} /></Field>
          </div>
          <div className="mt-3"><Field label="Headcount note"><Input value={plan.headcountNote} onChange={e => set("headcountNote", e.target.value)} disabled={ro} placeholder="50 seated dinner + free open concert" /></Field></div>
        </Section>

        <Section id="rationale" title="2 · Why this event (strategy & campus synergy)">
          <Field label="Objectives"><Textarea rows={4} value={plan.objectives} onChange={e => set("objectives", e.target.value)} disabled={ro} placeholder="Fill a slow February Saturday; bring concert crowd into dinner…" /></Field>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Synergy category"><Input value={plan.synergyCategory} onChange={e => set("synergyCategory", e.target.value)} disabled={ro} placeholder="Daypart / slow-season activation" /></Field>
            <Field label="Repeat status"><Input value={plan.repeatStatus} onChange={e => set("repeatStatus", e.target.value)} disabled={ro} list="proposal-repeat" placeholder="Pilot v1" /></Field>
            <datalist id="proposal-repeat"><option value="Pilot v1" /><option value="Annual recurring" /><option value="One-off" /></datalist>
          </div>
          <div className="mt-3"><Field label="Brand & repeat potential"><Textarea rows={3} value={plan.repeatNotes} onChange={e => set("repeatNotes", e.target.value)} disabled={ro} /></Field></div>
          <h3 className="mb-2 mt-4 text-sm font-semibold text-ink">Property by property</h3>
          <Rows
            ro={ro} rows={plan.synergy} onChange={v => set("synergy", v)}
            make={() => ({ id: newId("syn"), facility: "", role: "", disruption: "", secondary: "" })}
            heads={["Property / facility", "Role in the event", "Disruption", "Secondary revenue"]}
            render={(r, u) => [
              <Input key="f" aria-label="Property" value={r.facility} onChange={e => u({ facility: e.target.value })} disabled={ro} />,
              <Input key="r" aria-label="Role" value={r.role} onChange={e => u({ role: e.target.value })} disabled={ro} />,
              <Input key="d" aria-label="Disruption" value={r.disruption} onChange={e => u({ disruption: e.target.value })} disabled={ro} />,
              <Input key="s" aria-label="Secondary revenue" value={r.secondary} onChange={e => u({ secondary: e.target.value })} disabled={ro} />,
            ]}
          />
        </Section>

        <Section id="show" title="3 · Run of show" hint="One row per part of the night. Pick the room each part happens in and the kitchen the food comes from.">
          {showRows}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Dietary & ADA"><Textarea rows={3} value={plan.dietary} onChange={e => set("dietary", e.target.value)} disabled={ro} placeholder="Allergens collected at ticket purchase, 72 hrs out…" /></Field>
            <Field label="Seating plan"><Textarea rows={3} value={plan.seating} onChange={e => set("seating", e.target.value)} disabled={ro} placeholder="Single seating; dinner guests get held seats at the concert…" /></Field>
          </div>
        </Section>

        <Section id="revenue" title="4 · Revenue" hint="Pre-sold (Category A) vs day-of (Category B). Lines that scale move with paid guests in the scenarios; a sponsorship doesn't.">
          <Rows
            ro={ro} rows={plan.revenue} onChange={v => set("revenue", v)} reorder
            make={() => ({ id: newId("rev"), label: "", basis: "", units: null, rate: null, guaranteed: true, scales: true })}
            heads={["Stream", "Units × price", "Total", "Type"]}
            render={(r, u) => [
              <div key="l" className="min-w-[12rem] space-y-1"><Input aria-label="Stream" value={r.label} onChange={e => u({ label: e.target.value })} disabled={ro} placeholder="Dinner + preferred concert seat" /><Input aria-label="Basis" value={r.basis} onChange={e => u({ basis: e.target.value })} disabled={ro} placeholder="Basis (Tock, POS, contract)" /></div>,
              <div key="u" className="flex min-w-[10rem] items-center gap-1"><NumberInput aria-label="Units" value={r.units} onChange={v => u({ units: v })} disabled={ro} placeholder="Units" /><span className="text-zinc-500">×</span><NumberInput aria-label="Price" value={r.rate} onChange={v => u({ rate: v })} disabled={ro} placeholder="$" step="0.01" /></div>,
              <span key="t" className="tabular-nums">{fmt(revenueTotal(r), 2)}</span>,
              <div key="g" className="min-w-[8rem] space-y-1 text-sm">
                <Select aria-label="Category" value={r.guaranteed ? "a" : "b"} onChange={e => u({ guaranteed: e.target.value === "a" })} disabled={ro}><option value="a">A · Pre-sold</option><option value="b">B · Day-of</option></Select>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={r.scales} onChange={e => u({ scales: e.target.checked })} disabled={ro} />Scales with guests</label>
              </div>,
            ]}
          />
          <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <Stat label="Pre-sold (A)" value={fmt(numbers.guaranteed)} />
            <Stat label="Day-of (B)" value={fmt(numbers.speculative)} />
            <Stat label="Gross" value={fmt(numbers.gross)} detail={`${pctf(numbers.guaranteedPct)} pre-sold`} />
          </dl>
        </Section>

        <Section id="costs" title="5 · Costs, scenarios & downside" hint="Food comes from the linked Custom Menu; labor comes from Staffing (section 7). Add everything else here.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Food: linked Custom Menu" hint={menu ? `${fmt(menu.costPerGuest, 2)} per guest${menu.complete ? "" : " · estimate (some dishes not fully costed)"}` : "Food cost per guest comes from the menu's costing."}>
              {menuSelect}
            </Field>
            <div className="space-y-2 pt-5 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={plan.useMenuFoodCost} onChange={e => set("useMenuFoodCost", e.target.checked)} disabled={ro} />Use the menu&apos;s food cost</label>
              {header.customMenuId && <Link href={`/custom-menus/${header.customMenuId}`} className="text-action hover:underline">Open the menu →</Link>}
            </div>
          </div>
          <div className="mt-4">
            {expenseRows}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm" aria-label="Cost summary">
              <tbody>
                {numbers.costRows.filter(r => r.kind === "menu" || r.kind === "labor").map(r => <tr key={r.key} className="border-b border-hairline"><th scope="row" className="py-1 text-left font-normal">{r.label}<span className="block text-xs text-zinc-500">{r.basis}</span></th><td className="py-1 text-right tabular-nums">{fmt(r.amount, 2)}</td></tr>)}
                <tr className="border-b border-hairline font-semibold"><th scope="row" className="py-1 text-left">Total direct cost</th><td className="py-1 text-right tabular-nums">{fmt(numbers.totalCost, 2)}</td></tr>
                <tr className="font-semibold"><th scope="row" className="py-1 text-left">Net contribution</th><td className={cn("py-1 text-right tabular-nums", numbers.net < 0 && "text-safety-600")}>{fmt(numbers.net, 2)} ({pctf(numbers.margin)})</td></tr>
              </tbody>
            </table>
          </div>
          {plan.useMenuFoodCost && !menu && <p className="mt-2 text-sm text-watch-800">No menu linked, so food cost is $0 unless you add a food line above.</p>}
          {numbers.foodEstimate && <p className="mt-2 text-sm text-watch-800">Food cost is an estimate: some dishes on the menu aren&apos;t fully costed.</p>}

          <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">Three scenarios</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {scen.map(s => <Card key={s.key} className={cn("p-3 text-sm", s.key === "target" && "border-ink")}>
              <p className="font-semibold">{s.label} <span className="font-normal text-zinc-500">{s.capped ? "capped at capacity" : s.note}</span></p>
              <p>{s.guests} paid guests</p>
              <p>Gross {fmt(s.gross)} · Cost {fmt(s.cost)}</p>
              <p className={cn("font-semibold", s.net < 0 && "text-safety-600")}>Net {fmt(s.net)} ({pctf(s.margin)})</p>
            </Card>)}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <p className="text-sm"><strong>Break-even:</strong> {be.guests != null ? `${be.guests} paid guests (${fmt(be.gross)} gross)` : be.reason}</p>
            <Field label="Fringe on hourly labor (%)"><NumberInput value={plan.fringePct} onChange={v => set("fringePct", v)} disabled={ro} placeholder="e.g. 22" /></Field>
            <Field label="Max money at risk if nothing sells" hint="Non-refundable deposits"><NumberInput value={plan.maxExposure} onChange={v => set("maxExposure", v)} disabled={ro} step="0.01" placeholder="$" /></Field>
          </div>
        </Section>

        <Section id="logistics" title="6 · Logistics & feasibility">
          <Field label="Kitchen plan" hint="Which kitchen fires it, how food travels, and whether regular service gets squeezed."><Textarea rows={4} value={plan.kitchenPlan} onChange={e => set("kitchenPlan", e.target.value)} disabled={ro} placeholder="Fired from Ice House; plated and run to Zimmerman…" /></Field>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Kitchen load"><Input value={plan.kitchenLoad} onChange={e => set("kitchenLoad", e.target.value)} disabled={ro} placeholder="Est. % of capacity" /></Field>
            <Field label="Hot boxes / warmers"><Input value={plan.warmers} onChange={e => set("warmers", e.target.value)} disabled={ro} /></Field>
          </div>
          <div className="mt-3"><Field label="Weather plan"><Textarea rows={2} value={plan.weatherPlan} onChange={e => set("weatherPlan", e.target.value)} disabled={ro} placeholder="Indoors; n/a, or the rain plan" /></Field></div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Weather call deadline"><Input value={plan.weatherTrigger} onChange={e => set("weatherTrigger", e.target.value)} disabled={ro} placeholder="T − 48 hours" /></Field>
            <Field label="Backup location"><Input value={plan.backupLocation} onChange={e => set("backupLocation", e.target.value)} disabled={ro} /></Field>
            <Field label="Parking"><Input value={plan.parking} onChange={e => set("parking", e.target.value)} disabled={ro} /></Field>
            <Field label="Sound curfew"><Input value={plan.soundCurfew} onChange={e => set("soundCurfew", e.target.value)} disabled={ro} /></Field>
            <Field label="Restrooms"><Input value={plan.restrooms} onChange={e => set("restrooms", e.target.value)} disabled={ro} /></Field>
          </div>
        </Section>

        <Section id="staff" title="7 · Staffing & accountability (RACI)" hint="Leave the hourly rate blank for salaried staff: they're listed but not costed. Hourly rows feed the labor cost in section 5.">
          <Rows
            ro={ro} rows={plan.staff} onChange={v => set("staff", v)}
            make={() => ({ id: newId("stf"), unit: "", lead: "", raci: "R" as const, headcount: null, hours: null, rate: null })}
            heads={["Team / lead", "RACI", "People · hours", "$/hr · cost"]}
            render={(r, u) => [
              <div key="u" className="min-w-[11rem] space-y-1"><Input aria-label="Team" value={r.unit} onChange={e => u({ unit: e.target.value })} disabled={ro} /><Input aria-label="Lead" value={r.lead} onChange={e => u({ lead: e.target.value })} disabled={ro} placeholder="Accountable lead" /></div>,
              <Select key="r" aria-label="RACI" value={r.raci} onChange={e => u({ raci: e.target.value as (typeof RACI)[number] })} disabled={ro}>{RACI.map(x => <option key={x} value={x}>{RACI_LABEL[x]} ({x})</option>)}</Select>,
              <div key="h" className="flex min-w-[8rem] gap-1"><NumberInput aria-label="People" value={r.headcount} onChange={v => u({ headcount: v })} disabled={ro} placeholder="People" /><NumberInput aria-label="Total hours" value={r.hours} onChange={v => u({ hours: v })} disabled={ro} placeholder="Hrs" step="0.5" /></div>,
              <div key="c" className="min-w-[7rem] space-y-1"><NumberInput aria-label="Hourly rate" value={r.rate} onChange={v => u({ rate: v })} disabled={ro} placeholder="Salaried" step="0.01" /><span className="block text-xs tabular-nums text-zinc-600">{r.rate == null ? "Not costed" : fmt(staffCost(r, plan.fringePct), 2)}</span></div>,
            ]}
          />
          <p className="mt-2 text-sm text-zinc-600">{staffTotals(plan).headcount} people · {staffTotals(plan).hours} hours · loaded labor {fmt(numbers.labor, 2)}</p>
        </Section>

        <Section id="marketing" title="8 · Marketing & presale checkpoints" hint="Days before the event; dates fill in from the event date.">
          <Rows
            ro={ro} rows={plan.milestones} onChange={v => set("milestones", v)}
            make={() => ({ id: newId("ms"), daysOut: null, title: "", detail: "", ticketTarget: null })}
            heads={["Days out", "Checkpoint", "Tickets needed"]}
            render={(r, u) => [
              <div key="d" className="min-w-[6rem]"><NumberInput aria-label="Days before" value={r.daysOut} onChange={v => u({ daysOut: v == null ? null : Math.round(v) })} disabled={ro} placeholder="T −" /><span className="block text-xs text-zinc-500">{dateLabel(milestoneDate(eventDate, r.daysOut))}</span></div>,
              <div key="t" className="min-w-[12rem] space-y-1"><Input aria-label="Checkpoint" value={r.title} onChange={e => u({ title: e.target.value })} disabled={ro} /><Input aria-label="Detail" value={r.detail} onChange={e => u({ detail: e.target.value })} disabled={ro} placeholder="What has to be true" /></div>,
              <NumberInput key="n" aria-label="Tickets needed" value={r.ticketTarget} onChange={v => u({ ticketTarget: v })} disabled={ro} />,
            ]}
          />
          <h3 className="mb-2 mt-4 text-sm font-semibold text-ink">Where sales come from</h3>
          <Rows
            ro={ro} rows={plan.channels} onChange={v => set("channels", v)}
            make={() => ({ id: newId("ch"), channel: "", share: null })}
            heads={["Channel", "% of sales"]}
            render={(r, u) => [
              <Input key="c" aria-label="Channel" value={r.channel} onChange={e => u({ channel: e.target.value })} disabled={ro} />,
              <NumberInput key="s" aria-label="Share" value={r.share} onChange={v => u({ share: v })} disabled={ro} placeholder="%" />,
            ]}
          />
          {plan.channels.some(c => c.share != null) && Math.round(channelShareTotal(plan)) !== 100 && <p className="mt-2 text-sm text-watch-800">Channel shares add to {channelShareTotal(plan)}%, not 100%.</p>}
        </Section>

        <Section id="risks" title="9 · Risks & hard go / no-go triggers">
          <Rows
            ro={ro} rows={plan.risks} onChange={v => set("risks", v)}
            make={() => ({ id: newId("rsk"), risk: "", likelihood: "Low" as const, impact: "Med" as const, mitigation: "", owner: "", trigger: "" })}
            heads={["Risk", "Likelihood / impact", "Mitigation · owner", "Abort trigger"]}
            render={(r, u) => [
              <Input key="r" aria-label="Risk" value={r.risk} onChange={e => u({ risk: e.target.value })} disabled={ro} className="min-w-[9rem]" />,
              <div key="l" className="flex min-w-[9rem] gap-1">
                <Select aria-label="Likelihood" value={r.likelihood} onChange={e => u({ likelihood: e.target.value as (typeof LEVELS)[number] })} disabled={ro}>{LEVELS.map(l => <option key={l}>{l}</option>)}</Select>
                <Select aria-label="Impact" value={r.impact} onChange={e => u({ impact: e.target.value as (typeof LEVELS)[number] })} disabled={ro}>{LEVELS.map(l => <option key={l}>{l}</option>)}</Select>
              </div>,
              <div key="m" className="min-w-[12rem] space-y-1"><Textarea aria-label="Mitigation" rows={2} value={r.mitigation} onChange={e => u({ mitigation: e.target.value })} disabled={ro} /><Input aria-label="Owner" value={r.owner} onChange={e => u({ owner: e.target.value })} disabled={ro} placeholder="Owner" /></div>,
              <Input key="t" aria-label="Abort trigger" value={r.trigger} onChange={e => u({ trigger: e.target.value })} disabled={ro} className="min-w-[9rem]" placeholder={be.guests != null ? `< ${be.guests} tickets at T−7` : ""} />,
            ]}
          />
        </Section>

        <Section id="gates" title="10–11 · Two-stage approval gates" hint="Gate 1 releases marketing and presale spend. Gate 2 releases the full budget once presale targets are met.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Gate 1 budget (max spend)"><NumberInput value={plan.gate1Budget} onChange={v => set("gate1Budget", v)} disabled={ro} step="0.01" placeholder="$" /></Field>
            <div className="text-sm"><span className="mb-1 block text-xs font-semibold uppercase tracking-[0.02em] text-zinc-600">Gate 2 budget</span>{fmt(gate2Budget(numbers), 2)} <span className="text-zinc-500">= total direct cost</span></div>
          </div>
          {[1, 2].map(gate => <div key={gate} className="mt-4">
            <h3 className="mb-2 text-sm font-semibold text-ink">Gate {gate} sign-offs</h3>
            <Rows
              ro={ro} rows={plan.signoffs.filter(s => s.gate === gate)}
              onChange={v => set("signoffs", [...plan.signoffs.filter(s => s.gate !== gate), ...v].sort((a, b) => a.gate - b.gate))}
              make={() => ({ id: newId("so"), gate: gate as 1 | 2, role: "", name: "", status: "pending" as const, date: "" })}
              heads={["Role", "Name", "Status", "Date"]}
              render={(r, u) => [
                <Input key="r" aria-label="Role" value={r.role} onChange={e => u({ role: e.target.value })} disabled={ro} />,
                <Input key="n" aria-label="Name" value={r.name} onChange={e => u({ name: e.target.value })} disabled={ro} />,
                <Select key="s" aria-label="Status" value={r.status} onChange={e => u({ status: e.target.value as (typeof SIGNOFF_STATUSES)[number] })} disabled={ro}>{SIGNOFF_STATUSES.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</Select>,
                <DateInput key="d" aria-label="Date" value={r.date} onChange={e => u({ date: e.target.value })} disabled={ro} />,
              ]}
            />
          </div>)}
        </Section>

        <Section id="recon" title="12 · After the event: reconciliation" hint="Fill in within a week of the event. Budget figures come from this proposal.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Actual paid guests" hint={varianceText(numbers.headcount, plan.actualGuests, false)}><NumberInput value={plan.actualGuests} onChange={v => set("actualGuests", v)} disabled={ro} /></Field>
            <Field label="Actual revenue" hint={varianceText(numbers.gross, plan.actualRevenue, true)}><NumberInput value={plan.actualRevenue} onChange={v => set("actualRevenue", v)} disabled={ro} step="0.01" /></Field>
            <Field label="Actual direct cost" hint={varianceText(numbers.totalCost, plan.actualCost, true)}><NumberInput value={plan.actualCost} onChange={v => set("actualCost", v)} disabled={ro} step="0.01" /></Field>
            <Field label="Target NPS"><NumberInput value={plan.targetNps} onChange={v => set("targetNps", v)} disabled={ro} /></Field>
            <Field label="Actual NPS"><NumberInput value={plan.actualNps} onChange={v => set("actualNps", v)} disabled={ro} /></Field>
            <Field label="Recommendation">
              <Select value={plan.recommendation} onChange={e => set("recommendation", e.target.value as (typeof RECOMMENDATIONS)[number])} disabled={ro}>
                <option value="">Not yet</option><option value="repeat">Repeat: make it recurring</option><option value="modify">Modify: repeat with changes</option><option value="retire">Retire</option>
              </Select>
            </Field>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Variance notes"><Textarea rows={3} value={plan.varianceNotes} onChange={e => set("varianceNotes", e.target.value)} disabled={ro} /></Field>
            <Field label="Guest feedback"><Textarea rows={3} value={plan.feedback} onChange={e => set("feedback", e.target.value)} disabled={ro} /></Field>
          </div>
          <div className="mt-3"><Field label="Why that recommendation"><Textarea rows={2} value={plan.recommendationNotes} onChange={e => set("recommendationNotes", e.target.value)} disabled={ro} /></Field></div>
        </Section>
        </>}
      </div>

      {/* Side rail: the headline numbers and what's still missing */}
      <aside className="no-print mt-6 lg:mt-0" aria-label="Proposal numbers">
        <div className="space-y-4 lg:sticky lg:top-20">
          <Card className="p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.02em] text-zinc-600">Headline</p>
            <dl className="mt-2 space-y-1.5">
              <Row label="Paid guests" value={numbers.headcount ? String(numbers.headcount) : "—"} />
              <Row label="Gross revenue" value={fmt(numbers.gross)} />
              {!full && <Row label="Left after food" value={fmt(food.total)} strong />}
              <Row label={notFinal ? "Costs entered so far" : "Direct cost"} value={`(${fmt(numbers.totalCost)})`} />
              <Row label={notFinal ? "Net so far" : "Net"} value={`${fmt(numbers.net)} · ${pctf(numbers.margin)}`} strong negative={numbers.net < 0} />
              <Row label="Break-even" value={notFinal ? "Needs all costs" : be.guests != null ? `${be.guests} guests` : "—"} />
              <Row label="Pre-sold" value={pctf(numbers.guaranteedPct)} />
            </dl>
            {numbers.guaranteedCoversCost === false && <p className="mt-2 border-l-2 border-watch-600 bg-watch-50 px-2 py-1 text-xs text-watch-950">Pre-sold revenue ({fmt(numbers.guaranteed)}) doesn&apos;t cover direct cost ({fmt(numbers.totalCost)}).</p>}
            {(notFinal || open.revenue.length > 0) && <div className="mt-2 border-l-2 border-watch-600 bg-watch-50 px-2 py-1 text-xs text-watch-950">
              <p className="font-semibold">Not in these numbers yet</p>
              {notFinal && <p>Costs: {open.costs.map(c => c.owner ? `${c.label} (${c.owner})` : c.label).join(", ")}.</p>}
              {open.revenue.length > 0 && <p>Sales: {open.revenue.join(", ")}.</p>}
            </div>}
          </Card>
          <Card className="p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.02em] text-zinc-600">{missing.length ? `${full ? `Still to fill in for Gate ${plan.requestedGate}` : "Still to fill in"} (${missing.length})` : full ? "Ready for review" : "Ready to send"}</p>
            {missing.length > 0 ? <ul className="mt-2 space-y-1">{missing.map(m => <li key={m.text}><a href={`#${m.section}`} className="text-action hover:underline">{m.text}</a></li>)}</ul>
              : <p className="mt-1 text-zinc-600">{full ? "Every required field has something in it." : "Your parts are done. Anything still to come is listed on the brief."}</p>}
          </Card>
          <nav className="hidden text-sm lg:block" aria-label="Sections">
            <ul className="space-y-0.5">{(full ? SECTIONS : BRIEF_SECTIONS).map(([key, label]) => <li key={key}><a href={`#${key}`} className="text-zinc-600 hover:text-ink">{label}</a></li>)}</ul>
          </nav>
        </div>
      </aside>
    </div>
  );
}

function varianceText(budget: number, actual: number | null, money: boolean) {
  const v = variance(budget, actual);
  if (!v) return `Budget ${money ? fmt(budget) : budget}`;
  const sign = v.diff >= 0 ? "+" : "−";
  return `Budget ${money ? fmt(budget) : budget} · ${sign}${money ? fmt(Math.abs(v.diff)) : Math.abs(v.diff)}${v.pct != null ? ` (${sign}${Math.abs(v.pct).toFixed(1)}%)` : ""}`;
}

function words(s: string) {
  return s.trim() ? s.trim().split(/\s+/).length : 0;
}

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-16 p-4">
      <h2 className="font-display text-xl font-semibold text-ink">{title}</h2>
      {hint && <p className="mb-3 mt-0.5 text-sm text-zinc-500">{hint}</p>}
      {!hint && <div className="mb-3" />}
      {children}
    </Card>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="rounded-md border border-hairline p-2"><dt className="text-xs text-zinc-500">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>{detail && <dd className="text-xs text-zinc-500">{detail}</dd>}</div>;
}

function Row({ label, value, strong, negative }: { label: string; value: string; strong?: boolean; negative?: boolean }) {
  return <div className="flex justify-between gap-2"><dt className="text-zinc-600">{label}</dt><dd className={cn("tabular-nums", strong && "font-semibold", negative && "text-safety-600")}>{value}</dd></div>;
}

// Number field that keeps what you're typing (e.g. "12.") and reports null for blank.
function NumberInput({ value, onChange, ...props }: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> & { value: number | null; onChange: (v: number | null) => void }) {
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  const [seen, setSeen] = useState(value);
  // The value changed from outside (another row removed, a reload): show it.
  if (seen !== value) { setSeen(value); if (numOrNull(draft) !== value) setDraft(value == null ? "" : String(value)); }
  return <Input {...props} type="number" inputMode="decimal" step={props.step ?? "any"} value={draft} onChange={e => { const n = numOrNull(e.target.value); setDraft(e.target.value); setSeen(n); onChange(n); }} />;
}

// A small editable table: one row per item, with add / remove / move.
function Rows<T extends { id: string }>({ rows, onChange, make, heads, render, ro, reorder }: {
  rows: T[]; onChange: (rows: T[]) => void; make: () => T; heads: string[];
  render: (row: T, update: (patch: Partial<T>) => void) => ReactNode[]; ro: boolean; reorder?: boolean;
}) {
  const update = (id: string, patch: Partial<T>) => onChange(rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) => { const next = [...rows]; const [x] = next.splice(i, 1); next.splice(i + d, 0, x); onChange(next); };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-zinc-500">{heads.map(h => <th key={h} scope="col" className="px-1 pb-1 font-medium">{h}</th>)}{!ro && <th className="sr-only">Actions</th>}</tr></thead>
        <tbody>
          {rows.map((row, i) => <tr key={row.id} className="border-t border-hairline align-top">
            {render(row, patch => update(row.id, patch)).map((cell, c) => <td key={c} className="px-1 py-1.5">{cell}</td>)}
            {!ro && <td className="whitespace-nowrap px-1 py-1.5 text-right">
              {reorder && <><button type="button" className="px-1 text-zinc-500 hover:text-ink disabled:opacity-30" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="px-1 text-zinc-500 hover:text-ink disabled:opacity-30" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</button></>}
              <button type="button" className="px-1 text-zinc-500 hover:text-safety-600" aria-label="Remove row" onClick={() => onChange(rows.filter(r => r.id !== row.id))}>✕</button>
            </td>}
          </tr>)}
        </tbody>
      </table>
      {!ro && <button type="button" className="mt-1 text-sm text-action hover:underline" onClick={() => onChange([...rows, make()])}>+ Add row</button>}
    </div>
  );
}
