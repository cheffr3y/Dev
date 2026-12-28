"use client";

import { useState, useTransition } from "react";
import { addAllergenTag, dismissAllergenTag, type LabelReply } from "@/app/(app)/cleanup/actions";
import { allergenLabel } from "@/lib/recipes/allergens";
import type { LikelyMissing } from "@/lib/recipes/allergen-suggestions";
import { Button, Input } from "./ui";

// Likely missing allergens, one line per ingredient and allergen. Adding a tag or saying it doesn't
// apply is one person's decision about one allergen on one ingredient. Neither marks the label checked.

const label = (key: string) => allergenLabel(key).toLowerCase();

export function AllergenSuggestions({ rows, canEdit }: { rows: LikelyMissing[]; canEdit: boolean }) {
  return <ul className="space-y-2" aria-label="Likely missing allergens">
    {rows.map((row) => <Suggestion key={`${row.itemId}:${row.key}`} row={row} canEdit={canEdit} />)}
  </ul>;
}

function Suggestion({ row, canEdit }: { row: LikelyMissing; canEdit: boolean }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const save = (work: () => Promise<LabelReply>) => {
    setError("");
    start(async () => {
      try {
        const reply = await work();
        if (!reply.ok) setError(reply.error);
      } catch { setError("Couldn't save. Check your connection, then try again."); }
    });
  };
  return <li className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
    <span className="min-w-0 flex-1 basis-56">{row.itemName}{row.via && <> in {row.via}</>} isn’t tagged for <strong className="font-semibold">{label(row.key)}</strong>.</span>
    {canEdit && !asking && <span className="flex flex-wrap gap-2">
      <Button type="button" variant="danger" disabled={pending} aria-label={`Add ${label(row.key)} tag to ${row.itemName}`} onClick={() => save(() => addAllergenTag({ itemId: row.itemId, allergen: row.key }))}>{pending ? "Saving…" : `Add ${label(row.key)} tag`}</Button>
      <Button type="button" variant="secondary" disabled={pending} aria-label={`${row.itemName} has no ${label(row.key)}`} onClick={() => setAsking(true)}>Doesn’t apply</Button>
    </span>}
    {asking && <form className="flex w-full flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
      save(() => dismissAllergenTag({ itemId: row.itemId, allergen: row.key, reason }));
    }}>
      <label className="min-w-0 flex-1 basis-64 text-sm">How do you know {row.itemName} has no {label(row.key)}?
        <Input name="reason" required minLength={3} maxLength={300} placeholder="Read the label" autoFocus className="mt-1" />
      </label>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save reason"}</Button>
      <Button type="button" variant="secondary" disabled={pending} onClick={() => { setAsking(false); setError(""); }}>Cancel</Button>
    </form>}
    {error && <span role="alert" className="w-full text-sm text-danger">{error}</span>}
  </li>;
}
