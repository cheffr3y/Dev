"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { clockText, dayText, durationText, type PrepBar, type StepKind } from "@/lib/production/prep-timeline";
import type { ByproductBalance } from "@/lib/recipes/byproducts";
import { preciseNum } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { Button, cn, Field, Input, Notice, Select, TwoPane } from "@/components/ui";
import { saveServiceClock, saveTimeSteps, setPrepDone } from "./prep-actions";

export type BoardItem = {
  id: string; name: string; makes: string | null; usedIn: string[];
  bars: PrepBar[]; start: number | null; minutes: number | null; doneBy: string | null;
  amounts: { id: string; amount: string; name: string }[]; scaled: boolean;
  method: ReactNode; steps: Step[]; ownSteps: boolean; suggested: Step[];
};
type Step = { label: string; kind: StepKind; minutes: number | null };
type Choice = { key: string; label: string };

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
/** "Start by 5 pm today", or that it should have started already. */
function startText(item: BoardItem, now: number) {
  if (item.start == null) return null;
  const when = `${clockText(item.start)} ${dayText(item.start, now)}`;
  return item.start < now ? `Should have started by ${when}` : `Start by ${when}`;
}
const urgent = (item: BoardItem, now: number) => item.start != null && Math.floor(item.start / 1440) <= Math.floor(now / 1440);

export function PrepBoard({ eventKey, choices, items, byproducts, service, now, canEdit, first, children }: {
  eventKey: string; choices: Choice[]; items: BoardItem[]; byproducts: ByproductBalance[]; service: number | null; now: number; canEdit: boolean; first: string | null; children: ReactNode;
}) {
  const router = useRouter(), [, start] = useTransition();
  const [choice, choose] = useState(first), [error, setError] = useState("");
  const [done, mark] = useOptimistic(new Set(items.filter((item) => item.doneBy != null).map((item) => item.id)), (current: Set<string>, change: { id: string; on: boolean }) => {
    const next = new Set(current);
    if (change.on) next.add(change.id); else next.delete(change.id);
    return next;
  });
  const current = items.find((item) => item.id === choice) ?? items.find((item) => !done.has(item.id)) ?? items[0];
  const toggle = (item: BoardItem) => start(async () => {
    const on = !done.has(item.id);
    mark({ id: item.id, on }); setError("");
    try { const reply = await setPrepDone(eventKey, item.id, on); if (reply.error) setError(reply.error); }
    catch { setError(`Couldn’t save ${item.name}. Check your connection and try again.`); }
  });

  const timed = items.filter((item) => item.minutes != null), untimed = items.filter((item) => item.minutes == null);
  const from = service == null ? 0 : Math.min(now, service - 60, ...timed.filter((item) => !done.has(item.id)).map((item) => item.start ?? now));
  const place = (at: number) => service == null ? 0 : Math.min(100, Math.max(0, (at - from) / (service - from) * 100));
  const days = service == null ? [] : Array.from({ length: Math.floor(service / 1440) - Math.floor(from / 1440) + 1 }, (_, i) => Math.max(from, (Math.floor(from / 1440) + i) * 1440));
  // Names are dropped where they'd run into each other; the lines stay.
  const every = Math.max(1, Math.ceil(days.length / 5)), named = days.filter((day, i) => i % every === 0 && place(day) < 88 && (i !== 0 || days.length < 2 || place(days[every] ?? service!) > 11));

  const row = (item: BoardItem) => <tr key={item.id} className={cn(current?.id === item.id && "bg-selected print:bg-transparent")}>
    <td className="!px-1"><input type="checkbox" className="prep-check" checked={done.has(item.id)} onChange={() => toggle(item)} aria-label={`${item.name} is done`} /></td>
    <th scope="row"><button type="button" aria-pressed={current?.id === item.id} onClick={(event) => {
      choose(item.id);
      // On a phone the panel sits under the list, so go to it.
      const panel = event.currentTarget.closest(".two-pane")?.querySelector<HTMLElement>(".two-pane-panel");
      if (panel && panel.offsetLeft < 100) panel.scrollIntoView({ block: "start" });
    }} className={cn("min-h-11 w-full text-left font-medium [overflow-wrap:anywhere]", done.has(item.id) && "text-muted line-through")}>{item.name}</button></th>
    <td className="text-left text-muted">{item.makes ?? "Amount to confirm"}</td>
    <td className="prep-track text-left">
      {item.bars.length > 0 && service != null ? <>
        <span aria-hidden className={cn("prep-bars no-print", done.has(item.id) && "opacity-35")}>
          {days.slice(1).map((day) => <span key={day} className="absolute inset-y-0 w-px bg-line" style={{ left: `${place(day)}%` }} />)}
          {item.bars.filter((bar) => bar.end > from).map((bar, i) => <span key={i} title={`${bar.label}, ${durationText(bar.minutes)}`} className={cn("prep-bar", bar.kind === "WAITING" ? "bg-data-light" : "bg-data")} style={{ left: `${place(bar.start)}%`, width: `max(4px, calc(${place(bar.end) - place(bar.start)}% - 2px))` }} />)}
        </span>
        <span className="sr-only print:not-sr-only">{done.has(item.id) ? "Done" : startText(item, now)}, {durationText(item.minutes!)}</span>
      </> : <span className="text-muted">{item.minutes == null ? "No time set" : durationText(item.minutes)}</span>}
    </td>
  </tr>;

  return <TwoPane panelLabel="Chosen prep" panel={current ? <PrepPanel key={current.id} item={current} done={done.has(current.id)} now={now} canEdit={canEdit} onToggle={() => toggle(current)} /> : <p className="text-muted">Choose an event with recipes on it to see its prep.</p>}>
    {children}
    <div className="no-print mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
      {choices.length > 1 && <Field label="Event"><Select value={eventKey} onChange={(event) => router.push(`/production?event=${encodeURIComponent(event.target.value)}`)}>{choices.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</Select></Field>}
      {canEdit && items.length > 0 && <ServiceTime key={`${eventKey}-${service}`} eventKey={eventKey} service={service} />}
    </div>
    {error && <Notice kind="danger" title={error} className="mb-4">{null}</Notice>}
    {items.length > 0 && service == null && <Notice kind="warn" className="mb-4" title="No service time set.">{canEdit ? "Set when food goes out, and start times count back from it." : "A manager can set when food goes out. Start times count back from it."}</Notice>}
    {items.length > 0 ? <div role="region" aria-label="Prep timeline" tabIndex={0} className="data-table-scroll relative overflow-x-auto"><table className="event-table prep-table w-full min-w-[640px]">
      <thead><tr><th scope="col" className="w-12 !px-1"><span className="sr-only">Done</span></th><th scope="col" className="w-[24%] text-left">Prep</th><th scope="col" className="w-[13%] text-left">Makes</th>
        <th scope="col" className="text-left"><span className="sr-only print:not-sr-only">Suggested start</span>
          <span aria-hidden className="no-print relative block h-5">{named.map((day) => { const today = Math.floor(day / 1440) === Math.floor(now / 1440);
            return <span key={day} className={cn("absolute whitespace-nowrap", day !== from && "pl-1.5", today && "font-semibold text-brand")} style={{ left: `${place(day)}%` }}>{capital(dayText(day, now))}</span>; })}</span></th></tr></thead>
      <tbody>{timed.map(row)}</tbody>
      {untimed.length > 0 && <tbody><tr className="event-section"><th scope="rowgroup" colSpan={4}>No time set</th></tr>{untimed.map(row)}</tbody>}
    </table></div> : <p className="border-t border-line py-6 text-muted">No recipes on this event yet, so there’s nothing to prep.</p>}
    {timed.length > 0 && service != null && <p className="no-print mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-muted">
      <span className="flex items-center gap-2"><span aria-hidden className="h-3 w-[18px] rounded-[3px] bg-data" />Hands-on</span>
      <span className="flex items-center gap-2"><span aria-hidden className="h-3 w-[18px] rounded-[3px] bg-data-light" />Thawing, soaking, resting or freezing</span>
      <span>Start times are suggestions, counted back from service.</span>
    </p>}
    {byproducts.length > 0 && <section className="mt-8" aria-label="By-products">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">By-products</h2>
      <div role="region" aria-label="By-products needed" tabIndex={0} className="data-table-scroll relative overflow-x-auto"><table className="event-table w-full min-w-[520px]">
        <thead><tr><th scope="col" className="text-left">By-product</th><th scope="col">Left over</th><th scope="col">Needed</th><th scope="col">Short</th><th scope="col" className="text-left">Used in</th></tr></thead>
        <tbody>{byproducts.map((item) => { const amount = (value: number | null) => value == null ? "Can’t tell" : `${preciseNum(value)} ${unitLabel(item.unit)}`;
          return <tr key={item.id}><th scope="row"><span className="font-medium">{item.name}</span><span className="block text-[13px] text-muted">From {item.makerName}{item.available === 0 ? ", which isn’t being made for this event" : ""}</span></th>
            <td>{amount(item.available)}</td><td>{amount(item.needed)}</td><td className={cn(item.short != null && item.short > 0 && "font-semibold text-danger")}>{item.short === 0 ? "None" : amount(item.short)}</td><td className="text-left text-muted">{item.usedBy.join(", ")}</td></tr>; })}</tbody>
      </table></div>
      <p className="mt-2 text-[13px] text-muted">A shortage never adds a batch. Check the walk-in, or make more of the recipe it comes from.</p>
    </section>}
  </TwoPane>;
}

function PrepPanel({ item, done, now, canEdit, onToggle }: { item: BoardItem; done: boolean; now: number; canEdit: boolean; onToggle: () => void }) {
  const when = startText(item, now);
  return <>
    {(when || done) && <p className={cn("font-medium", done ? "text-muted" : urgent(item, now) ? "text-danger" : "text-muted")}>{done ? item.doneBy ? `Done, marked by ${item.doneBy}` : "Done" : when}</p>}
    <h2 className="text-title [overflow-wrap:anywhere]">{item.name}</h2>
    <p className="mt-1 text-muted">{item.usedIn.length ? `For ${item.usedIn.join(", ")}` : "On the menu"}</p>
    <Button type="button" onClick={onToggle} variant={done ? "secondary" : "primary"} className="mt-4">{done ? "Mark as not done" : "Mark as done"}</Button>
    {!item.scaled && <p className="mt-5 text-warn">This event’s amount can’t be worked out. Amounts below are for one standard batch.</p>}
    {item.amounts.length > 0 && <dl aria-label="Amounts" className="mt-5 border-b border-line-strong">{item.amounts.map((line) => <div key={line.id} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 border-t border-line-strong py-2.5"><dt className="font-semibold">{line.amount}</dt><dd>{line.name}</dd></div>)}</dl>}
    <div className="mt-6">{item.method}</div>
    <p className="mt-6"><Link href={`/recipes/${item.id}`} className="text-data underline underline-offset-4">Open the recipe</Link></p>
    <TimeSteps item={item} canEdit={canEdit} />
  </>;
}

/** The recipe's own times. Times found in the method are only filled in to check; nothing is kept until Save. */
function TimeSteps({ item, canEdit }: { item: BoardItem; canEdit: boolean }) {
  const [editing, setEditing] = useState(false), [offered, setOffered] = useState(false);
  const [steps, setSteps] = useState<Step[]>(item.steps), [error, setError] = useState(""), [pending, start] = useTransition();
  const change = (index: number, value: Partial<Step>) => setSteps(steps.map((step, i) => i === index ? { ...step, ...value } : step));
  const save = () => start(async () => {
    setError("");
    try { const reply = await saveTimeSteps(item.id, steps); if (reply.error) setError(reply.error); else { setEditing(false); setOffered(false); } }
    catch { setError("Couldn’t save the times. Check your connection and try again."); }
  });
  const open = (from: Step[], fromMethod: boolean) => { setSteps(from.length ? from : [{ label: "", kind: "HANDS_ON", minutes: null }]); setOffered(fromMethod); setError(""); setEditing(true); };
  return <section aria-label="Prep times" className="mt-8 border-t border-line-strong pt-5">
    <h3 className="text-lg font-semibold tracking-[-0.02em]">Prep times</h3>
    {!editing ? <>
      {item.steps.length ? <ul className="mt-1">{item.steps.map((step, i) => <li key={i} className="flex justify-between gap-4 border-b border-line-strong py-2"><span>{step.label}<span className="block text-[13px] text-muted">{step.kind === "WAITING" ? "Waiting" : "Hands-on"}</span></span><span className="shrink-0">{durationText(step.minutes!)}</span></li>)}</ul>
        : <p className="mt-1 text-muted">Nobody has set how long this takes.</p>}
      {canEdit && <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => open(item.steps, false)}>{item.steps.length ? "Change times" : "Set times"}</Button>
        {!item.ownSteps && item.suggested.length > 0 && <Button type="button" variant="secondary" onClick={() => open(item.suggested, true)}>Check times from the method</Button>}
      </div>}
    </> : <form aria-label="Edit prep times" className="mt-2 space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
      {offered && <p className="text-warn">These came from the wording of the method, using the longer end of any range. Check each one before you save.</p>}
      {steps.map((step, i) => <fieldset key={i} className="border-t border-line-strong pt-3"><legend className="sr-only">Step {i + 1}</legend>
        <Field label="Step"><Input value={step.label} maxLength={120} onChange={(event) => change(i, { label: event.target.value })} /></Field>
        <div className="mt-2 grid grid-cols-[5.5rem_5.5rem_minmax(0,1fr)] gap-2">
          <Field label="Hours"><Input type="number" min="0" step="any" value={step.minutes == null ? "" : Math.floor(step.minutes / 60)} onChange={(event) => change(i, { minutes: total(event.target.value, step.minutes == null ? "" : String(step.minutes % 60)) })} /></Field>
          <Field label="Minutes"><Input type="number" min="0" max="59" step="1" value={step.minutes == null ? "" : step.minutes % 60} onChange={(event) => change(i, { minutes: total(step.minutes == null ? "" : String(Math.floor(step.minutes / 60)), event.target.value) })} /></Field>
          <Field label="Kind"><Select value={step.kind} onChange={(event) => change(i, { kind: event.target.value as StepKind })}><option value="HANDS_ON">Hands-on</option><option value="WAITING">Waiting</option></Select></Field>
        </div>
        <button type="button" onClick={() => setSteps(steps.filter((_, at) => at !== i))} className="min-h-11 text-sm text-danger underline underline-offset-4">Remove step {i + 1}</button>
      </fieldset>)}
      <button type="button" onClick={() => setSteps([...steps, { label: "", kind: "HANDS_ON", minutes: null }])} className="min-h-11 text-data underline underline-offset-4">Add a step</button>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2"><Button disabled={pending}>{pending ? "Saving…" : "Save times"}</Button><Button type="button" variant="secondary" disabled={pending} onClick={() => setEditing(false)}>Cancel</Button></div>
      <p className="text-[13px] text-muted">These belong to the recipe, so every event that uses it gets them.</p>
    </form>}
  </section>;
}
function total(hours: string, minutes: string): number | null {
  if (hours.trim() === "" && minutes.trim() === "") return null;
  const value = Math.round(Number(hours || 0) * 60 + Number(minutes || 0));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function ServiceTime({ eventKey, service }: { eventKey: string; service: number | null }) {
  const saved = service == null ? "" : `${String(Math.floor(service % 1440 / 60)).padStart(2, "0")}:${String(service % 60).padStart(2, "0")}`;
  const [clock, setClock] = useState(saved), [error, setError] = useState(""), [pending, start] = useTransition();
  return <form aria-label="Service time" className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); start(async () => {
    setError("");
    try { setError((await saveServiceClock(eventKey, clock)).error); } catch { setError("Couldn’t save the time. Try again."); }
  }); }}>
    <Field label="Food goes out at"><Input type="time" required value={clock} onChange={(event) => setClock(event.target.value)} /></Field>
    {clock !== saved && <Button variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>}
    {error && <p role="alert" className="self-center text-sm text-danger">{error}</p>}
  </form>;
}
