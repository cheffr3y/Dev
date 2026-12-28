"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { AskDialog, type Question } from "@/components/AskDialog";
import { SaveStatus } from "@/components/SaveStatus";
import { Button } from "@/components/ui";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";
import type { OtherCategory } from "@/lib/recipes/recipe-categories";
import { mergeRecipeCategory, type LabelReply } from "./actions";

const count = (n: number) => `${n} recipe${n === 1 ? "" : "s"}`;
const label = (name: string) => name.trim() ? `“${name}”` : "(blank)";

export function RecipeCategories({ groups, canEdit }: { groups: OtherCategory[]; canEdit: boolean }) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [question, setQuestion] = useState<Question | null>(null);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [pending, start] = useTransition();

  const move = (group: OtherCategory, to: string) => {
    setNote(null);
    start(async () => {
      let reply: LabelReply;
      try { reply = await mergeRecipeCategory({ from: group.name, to, expected: group.recipes.length }); }
      catch { reply = { ok: false, error: "Couldn't reach the server. Check the list, then try again." }; }
      setNote({ failed: !reply.ok, text: reply.ok ? `Moved ${count(group.recipes.length)} from ${label(group.name)} into “${to}”.` : reply.error });
    });
  };
  const ask = (group: OtherCategory, to: string) => setQuestion({
    title: `Move ${count(group.recipes.length)} from ${label(group.name)} into “${to}”?`,
    body: "This changes the category only. Each recipe's history notes the old one, but there is no single undo.",
    lines: group.recipes,
    yes: `Move ${count(group.recipes.length)}`,
    run: () => move(group, to),
  });

  return <div>
    <ul className="divide-y divide-hairline">
      {groups.map((group) => {
        const to = picked[group.name] ?? group.suggested ?? "";
        return <li key={group.name} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <Link href={`/recipes?${new URLSearchParams({ category: group.name })}`} className="font-medium text-ink underline-offset-2 hover:underline">{label(group.name)}</Link>
            <span className="ml-2 text-zinc-500">{count(group.recipes.length)}</span>
            <span className="block truncate text-xs text-zinc-500">{group.recipes.slice(0, 4).map((recipe) => recipe.name).join(", ")}{group.recipes.length > 4 ? ` and ${group.recipes.length - 4} more` : ""}</span>
          </div>
          {canEdit && <div className="flex flex-wrap items-center gap-2">
            <select aria-label={`Move ${label(group.name)} to`} value={to} onChange={(event) => setPicked((now) => ({ ...now, [group.name]: event.target.value }))} className="rounded border border-hairline bg-canvas px-2 py-1.5 text-sm">
              <option value="">Choose a category…</option>
              {RECIPE_CATEGORIES.map((name) => <option key={name} value={name}>{name}{name === group.suggested ? " (suggested)" : ""}</option>)}
            </select>
            <Button type="button" variant="secondary" disabled={pending || !to} aria-label={`Move ${count(group.recipes.length)} from ${label(group.name)}`} onClick={() => ask(group, to)}>Move {group.recipes.length}…</Button>
          </div>}
        </li>;
      })}
    </ul>
    {pending ? <SaveStatus state="saving" className="mt-3" /> : note && <SaveStatus state={note.failed ? "error" : "saved"} message={note.text} className="mt-3" />}
    {question && <AskDialog question={question} onClose={() => setQuestion(null)} />}
  </div>;
}
