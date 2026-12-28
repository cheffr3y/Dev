"use client";

import { useActionState } from "react";
import { dismissRecipeCheck } from "@/app/(app)/recipes/actions";
import { MAIN_PROTEIN, proteinPrompt } from "@/lib/recipes/main-protein";
import { Button, Input, Notice } from "./ui";

/** A question, not a verdict: the cost stays on screen, labeled "may be low". */
export function ProteinNotice({ recipeId, word, canEdit }: { recipeId: string; word: string; canEdit: boolean }) {
  const [state, action, pending] = useActionState(dismissRecipeCheck, { error: "" });
  return <Notice kind="warn" title={proteinPrompt(word)} className="mt-3">
    The cost may be low.
    {canEdit && <details className="mt-1"><summary className="cursor-pointer text-data underline underline-offset-4">Nothing is missing</summary>
      <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
        <input type="hidden" name="recipeId" value={recipeId} /><input type="hidden" name="check" value={MAIN_PROTEIN} />
        <label className="min-w-0 flex-1 basis-56 text-sm">Reason, if it helps the next person<Input name="reason" maxLength={300} className="mt-1" /></label>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Stop asking"}</Button>
      </form></details>}
    {state.error && <p role="alert" className="mt-1 text-danger">{state.error}</p>}
  </Notice>;
}
