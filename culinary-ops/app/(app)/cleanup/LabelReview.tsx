"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { AllergenPicker } from "@/components/AllergenPicker";
import { SaveStatus } from "@/components/SaveStatus";
import { Button } from "@/components/ui";
import { useLeaveGuard } from "@/components/useLeaveGuard";
import { suggestLabel, type LabelSuggestion } from "@/lib/cleanup/label-suggestions";
import { allergenLabels, parseAllergens, serializeAllergens } from "@/lib/recipes/allergens";
import { DIETS, dietLabel, parseDiet } from "@/lib/recipes/diet";
import { acceptLabelSuggestions, markChecked, setLabelAllergens, setLabelDiet, type LabelReply } from "./actions";

// The label list, worked in bulk. Diet, allergens and suggestions save tags only; "checked" is its own
// step that names every ingredient first. Ticks, scroll and the category filter stay put after a save.

export type LabelRow = { id: string; name: string; category: string; detail: string; allergens: string; diet: string };
type Question = { title: string; body: string; lines: { id: string; name: string; text: string; warn?: string }[]; yes: string; run: () => void };

const seen = ({ id, allergens, diet }: LabelRow) => ({ id, allergens, diet });
const tagText = (row: { allergens: string; diet: string }) => `${allergenLabels(parseAllergens(row.allergens)) || "No allergens tagged"} · ${row.diet ? dietLabel(parseDiet(row.diet)) : "Diet not tagged"}`;
const hintText = (hint: LabelSuggestion) => [hint.diet && dietLabel(hint.diet), ...hint.allergens.map((key) => allergenLabels([key]))].filter(Boolean).join(" + ");
const count = (n: number) => `${n} ingredient${n === 1 ? "" : "s"}`;
const field = "rounded border border-hairline bg-canvas px-2 py-1.5 text-sm";

async function attempt(work: () => Promise<LabelReply>): Promise<LabelReply> {
  try { return await work(); } catch { return { ok: false, error: "Couldn't reach the server. Check the list, then try again." }; }
}

export function LabelReview({ rows, limit, showAll }: { rows: LabelRow[]; limit: number; showAll: boolean }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [category, setCategory] = useState("");
  const [all, setAll] = useState(false);
  const [diet, setDiet] = useState("");
  const [question, setQuestion] = useState<Question | null>(null);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [busyRows, setBusyRows] = useState<ReadonlySet<string>>(new Set());
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);

  const matching = category ? rows.filter((row) => row.category === category) : rows;
  const shown = all || showAll ? matching : matching.slice(0, limit);
  // Only ticked rows that are on screen: a filter never leaves hidden ones in the group.
  const chosen = shown.filter((row) => picked.has(row.id));
  const hints = chosen.flatMap((row) => { const suggested = suggestLabel(row); return suggested ? [{ ...seen(row), suggested }] : []; });
  const waiting = pending || chosen.some((row) => busyRows.has(row.id));
  const categories = [...new Set(rows.map((row) => row.category))].sort((a, b) => a.localeCompare(b));

  useLeaveGuard({
    unsaved: () => !!root.current?.querySelector('[data-unsaved="true"]'),
    settle: () => Promise.resolve(),
    message: "Allergen changes haven't been saved. Leave without them?",
    stays: (place) => place.pathname === location.pathname,
    holdsForm: (form) => !form.closest("main"),
    back: true,
  });

  const pick = (ids: string[], on: boolean) => setPicked((now) => { const next = new Set(now); for (const id of ids) if (on) next.add(id); else next.delete(id); return next; });
  const markBusy = (id: string, on: boolean) => setBusyRows((now) => { if (now.has(id) === on) return now; const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; });
  const run = (work: () => Promise<LabelReply>, done: string, after?: () => void) => {
    setNote(null);
    start(async () => {
      const reply = await attempt(work);
      setNote({ text: reply.ok ? done : reply.error, failed: !reply.ok });
      if (reply.ok) after?.();
    });
  };
  const askChecked = (group: LabelRow[]) => {
    const open = group.filter((row) => root.current?.querySelector(`[data-row="${CSS.escape(row.id)}"] [data-unsaved="true"]`));
    if (open.length) { setNote({ text: `Save or cancel the allergen changes on ${open.map((row) => row.name).join(", ")} first.`, failed: true }); return; }
    setNote(null);
    setQuestion({
      title: group.length === 1 ? `You've checked the label for ${group[0].name}?` : `You've checked the labels for these ${count(group.length)}?`,
      body: `The allergens and diet below should match ${group.length === 1 ? "the product label" : "each product label"}. Recipes and menus rely on this.`,
      // Once checked the row leaves the list, so a suggestion nobody took is named here.
      lines: group.map((row) => { const hint = suggestLabel(row); return { id: row.id, name: row.name, text: tagText(row), warn: hint ? `Suggested but not tagged: ${hintText(hint)}` : undefined }; }),
      yes: group.length === 1 ? "Yes, label checked" : `Yes, mark ${group.length} checked`,
      run: () => run(() => markChecked(group.map(seen)), `Marked ${count(group.length)} checked.`, () => pick(group.map((row) => row.id), false)),
    });
  };
  const applyDiet = () => {
    const to = diet === "none" ? "" : diet, label = to ? dietLabel(parseDiet(to)) : "Not tagged";
    const save = () => run(() => setLabelDiet({ ids: chosen.map((row) => row.id), diet: to }), `Set ${count(chosen.length)} to ${label}. Labels still need checking.`, () => setDiet(""));
    const replaced = chosen.filter((row) => row.diet && row.diet !== to);
    if (!replaced.length) { save(); return; }
    setQuestion({
      title: `Change the diet on ${count(replaced.length)} that already ${replaced.length === 1 ? "has" : "have"} one?`,
      body: chosen.length > replaced.length ? `The other ${chosen.length - replaced.length} selected will be set to ${label} too.` : "This replaces the diet someone already set.",
      lines: replaced.map((row) => ({ id: row.id, name: row.name, text: `${dietLabel(parseDiet(row.diet))} → ${label}` })),
      yes: to ? `Change to ${label}` : "Clear the diet",
      run: save,
    });
  };

  return <div ref={root}>
    <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline pb-3">
      <SelectAll total={shown.length} chosen={chosen.length} onChange={(on) => pick(shown.map((row) => row.id), on)} />
      <label className="flex items-center gap-2 text-sm text-zinc-600">Category
        <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)} className={field}>
          <option value="">All categories</option>
          {categories.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
    </div>
    <ul className="divide-y divide-hairline">
      {shown.map((row) => <Row key={row.id} row={row} picked={picked.has(row.id)} waiting={pending} onPick={(on) => pick([row.id], on)} onChecked={() => askChecked([row])} onBusy={markBusy} />)}
    </ul>
    {matching.length > shown.length && <button type="button" onClick={() => setAll(true)} className="mt-3 text-sm text-gold underline">Show all {matching.length}</button>}
    {(chosen.length > 0 || note || pending) && <div role="region" aria-label="Bulk actions" className="sticky bottom-0 z-10 -mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-hairline bg-cream px-4 py-3 sm:-mx-5 sm:px-5">
      {chosen.length > 0 && <>
        <span className="text-sm font-medium">{chosen.length} selected</span>
        <span className="flex items-center gap-2">
          <select aria-label="Diet for selected ingredients" value={diet} onChange={(event) => setDiet(event.target.value)} className={field}>
            <option value="">Choose a diet…</option>
            {DIETS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            <option value="none">Not tagged</option>
          </select>
          <Button type="button" variant="secondary" disabled={waiting || !diet} onClick={applyDiet}>Set diet</Button>
        </span>
        {hints.length > 0 && <Button type="button" variant="secondary" disabled={waiting} onClick={() => run(() => acceptLabelSuggestions(hints), `Filled in suggestions on ${count(hints.length)}. Labels still need checking.`)}>Use suggestions ({hints.length})</Button>}
        <Button type="button" disabled={waiting} onClick={() => askChecked(chosen)}>Mark checked…</Button>
        <button type="button" onClick={() => setPicked(new Set())} className="text-sm text-zinc-600 underline">Clear selection</button>
      </>}
      {pending ? <SaveStatus state="saving" /> : note && <SaveStatus state={note.failed ? "error" : "saved"} message={note.text} />}
    </div>}
    {question && <Ask question={question} onClose={() => setQuestion(null)} />}
  </div>;
}

function SelectAll({ total, chosen, onChange }: { total: number; chosen: number; onChange: (on: boolean) => void }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (box.current) box.current.indeterminate = chosen > 0 && chosen < total; }, [chosen, total]);
  return <label className="flex cursor-pointer items-center gap-2 text-sm">
    <input ref={box} type="checkbox" checked={total > 0 && chosen === total} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 rounded border-zinc-300" />
    Select all {total} shown
  </label>;
}

function Row({ row, picked, waiting, onPick, onChecked, onBusy }: {
  row: LabelRow; picked: boolean; waiting: boolean; onPick: (on: boolean) => void; onChecked: () => void; onBusy: (id: string, on: boolean) => void;
}) {
  const [diet, showDiet] = useOptimistic(row.diet);
  const [saving, start] = useTransition();
  const [result, setResult] = useState<{ error?: string; retry?: () => void } | null>(null);
  const [editing, setEditing] = useState<string[] | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  useEffect(() => onBusy(row.id, saving), [onBusy, row.id, saving]);

  const save = (work: () => Promise<LabelReply>, before?: () => void, after?: () => void, retry?: () => void) => {
    setResult(null);
    start(async () => {
      before?.();
      const reply = await attempt(work);
      setResult(reply.ok ? {} : { error: reply.error, retry });
      if (reply.ok) after?.();
    });
  };
  const saveDiet = (value: string) => save(() => setLabelDiet({ ids: [row.id], diet: value }), () => showDiet(value), undefined, () => saveDiet(value));
  const hint = suggestLabel({ ...row, diet });
  const close = () => { setEditing(null); setTimeout(() => editButton.current?.focus()); };

  return <li data-row={row.id} className={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center ${picked ? "bg-stone/60" : ""}`}>
    <label className="flex w-fit cursor-pointer items-center self-start p-1"><input type="checkbox" aria-label={`Select ${row.name}`} checked={picked} onChange={(event) => onPick(event.target.checked)} className="h-4 w-4 rounded border-zinc-300" /></label>
    <div className="min-w-0">
      <Link href={`/items/${row.id}`} className="font-medium text-ink underline-offset-2 hover:underline">{row.name}</Link>
      <span className="block text-xs text-zinc-500">{row.category} · {row.detail}</span>
      <span className="block text-xs text-zinc-600">Allergens: {allergenLabels(parseAllergens(row.allergens)) || "none tagged"}</span>
      {hint && <span className="mt-1 inline-flex flex-wrap items-center gap-2 rounded border border-dashed border-zinc-300 px-2 py-0.5 text-xs text-zinc-600">
        <span>Suggested: <strong className="font-semibold">{hintText(hint)}</strong></span>
        <button type="button" disabled={waiting || saving} aria-label={`Use suggestion for ${row.name}`} className="text-gold underline disabled:opacity-50"
          onClick={() => save(() => acceptLabelSuggestions([{ ...seen(row), suggested: hint }]))}>Use</button>
      </span>}
    </div>
    <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:justify-end">
      {saving ? <SaveStatus state="saving" className="text-xs" /> : result && <SaveStatus state={result.error ? "error" : "saved"} message={result.error} onRetry={result.retry} className="text-xs" />}
      <select aria-label={`Diet for ${row.name}`} value={diet} onChange={(event) => saveDiet(event.target.value)} className={field}>
        <option value="">Diet not tagged</option>
        {DIETS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
      </select>
      <button ref={editButton} type="button" aria-expanded={!!editing} aria-label={`Edit allergens for ${row.name}`} onClick={() => setEditing(editing ? null : parseAllergens(row.allergens))} className="px-1 text-xs text-gold underline">Edit allergens</button>
      <button type="button" disabled={waiting || saving} aria-label={`Label checked for ${row.name}`} onClick={onChecked} className="rounded-full border border-ink px-3 py-1.5 text-sm font-medium text-ink hover:bg-ink hover:text-white disabled:opacity-50">Label checked</button>
    </div>
    {editing && <AllergenEditor name={row.name} tagged={editing} saving={saving} onCancel={close}
      onSave={(change) => save(() => setLabelAllergens({ id: row.id, ...change }), undefined, close)} />}
  </li>;
}

function AllergenEditor({ name, tagged, saving, onSave, onCancel }: { name: string; tagged: string[]; saving: boolean; onSave: (change: { add: string[]; remove: string[] }) => void; onCancel: () => void }) {
  const [now, setNow] = useState(tagged.join(","));
  const read = (form: HTMLFormElement) => parseAllergens(serializeAllergens(new FormData(form).getAll("allergen").map(String)));
  return <form aria-label={`Allergens for ${name}`} data-unsaved={now !== tagged.join(",")} onChange={(event) => setNow(read(event.currentTarget).join(","))} onSubmit={(event) => {
    event.preventDefault();
    const keys = read(event.currentTarget);
    onSave({ add: keys.filter((key) => !tagged.includes(key)), remove: tagged.filter((key) => !keys.includes(key)) });
  }} className="space-y-3 rounded-lg border border-hairline bg-cream p-3 col-span-full sm:col-start-2 sm:col-end-4">
    <AllergenPicker selected={tagged} />
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" variant="secondary" disabled={saving || now === tagged.join(",")}>Save allergens</Button>
      <Button type="button" variant="secondary" disabled={saving} onClick={onCancel}>Cancel</Button>
      <span className="text-xs text-zinc-500">Saves the tags only. The label still needs checking.</span>
    </div>
  </form>;
}

function Ask({ question, onClose }: { question: Question; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; if (element && !element.open) element.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby="label-question" onClose={onClose} className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-hairline bg-canvas p-5 text-ink shadow-2xl backdrop:bg-ink/40">
    <h2 id="label-question" className="font-display text-xl">{question.title}</h2>
    <p className="mt-2 text-sm text-zinc-600">{question.body}</p>
    <ul className="mt-3 max-h-[45vh] divide-y divide-hairline overflow-y-auto rounded border border-hairline text-sm" tabIndex={0} aria-label="Ingredients">
      {question.lines.map((line) => <li key={line.id} className="px-3 py-2"><span className="font-medium">{line.name}</span><span className="block text-xs text-zinc-600">{line.text}</span>{line.warn && <span className="block text-xs font-medium text-watch-800">{line.warn}</span>}</li>)}
    </ul>
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <Button type="button" variant="secondary" autoFocus onClick={() => dialog.current?.close()}>Cancel</Button>
      <Button type="button" onClick={() => { dialog.current?.close(); question.run(); }}>{question.yes}</Button>
    </div>
  </dialog>;
}
