"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { removeByproductUse, retireByproduct, saveByproduct, saveByproductUse } from "@/app/(app)/recipes/actions";
import { ConfirmSubmitButton } from "./ConfirmSubmitButton";
import { Button, Field, Input, Select } from "./ui";

// Whey from ricotta: what a recipe leaves behind, and what it uses from others. Each form saves on its own.

export type MadeByproduct = { id: string; name: string; quantity: number; unit: string; holdLifeDays: number | null; storage: string | null; usedBy: string[] };
export type UsedByproduct = { id: string; byproductId: string; name: string; makerName: string; quantity: number; unit: string; note: string | null };
export type ByproductChoice = { id: string; name: string; makerName: string; unit: string };

export function ByproductEditor({ recipeId, recipeName, made, used, choices }: { recipeId: string; recipeName: string; made: MadeByproduct[]; used: UsedByproduct[]; choices: ByproductChoice[] }) {
  const open = choices.filter((choice) => !used.some((row) => row.byproductId === choice.id));
  return <section id="recipe-byproducts" aria-label="By-products" className="mt-8 space-y-6">
    <div>
      <h2 className="text-lg font-semibold tracking-[-0.02em]">By-products</h2>
      <p className="mt-1 text-muted">Something this recipe leaves behind that another one uses, like whey from ricotta. It’s free where it’s used, and it carries this recipe’s allergens with it.</p>
    </div>
    {made.map((row) => <details key={row.id} className="border-t border-line-strong pt-3"><summary className="cursor-pointer font-medium">{row.name}, {row.quantity} {row.unit} per batch<span className="ml-3 text-sm font-normal text-muted">{row.usedBy.length ? `Used in ${row.usedBy.join(", ")}` : "Not used yet"}</span></summary>
      <div className="mt-3 space-y-3"><MadeForm recipeId={recipeId} row={row} />
        <form action={retireByproduct}><input type="hidden" name="id" value={row.id} /><ConfirmSubmitButton message={row.usedBy.length ? `Stop offering ${row.name}? ${row.usedBy.join(", ")} will keep it.` : `Remove ${row.name} from ${recipeName}?`} className="min-h-11 text-sm text-danger underline underline-offset-4">Remove {row.name}</ConfirmSubmitButton></form></div>
    </details>)}
    <details className="border-t border-line-strong pt-3"><summary className="cursor-pointer font-medium text-data">Add something this recipe leaves behind</summary><div className="mt-3"><MadeForm key={made.length} recipeId={recipeId} /></div></details>
    {used.map((row) => <details key={row.id} className="border-t border-line-strong pt-3"><summary className="cursor-pointer font-medium">Uses {row.quantity} {row.unit} of {row.name}<span className="ml-3 text-sm font-normal text-muted">From {row.makerName}</span></summary>
      <div className="mt-3 space-y-3"><UseForm recipeId={recipeId} row={row} choices={choices} />
        <form action={removeByproductUse}><input type="hidden" name="id" value={row.id} /><ConfirmSubmitButton message={`Remove ${row.name} from ${recipeName}?`} className="min-h-11 text-sm text-danger underline underline-offset-4">Remove {row.name}</ConfirmSubmitButton></form></div>
    </details>)}
    {open.length > 0 ? <details className="border-t border-line-strong pt-3"><summary className="cursor-pointer font-medium text-data">Use a by-product in this recipe</summary><div className="mt-3"><UseForm key={used.length} recipeId={recipeId} choices={open} /></div></details>
      : !choices.length && <p className="text-sm text-muted">To use one here, first add it to the recipe that makes it.</p>}
  </section>;
}

// Not “action=”: React clears that form when it settles, and a refused save would lose what was typed.
const submit = (action: (data: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  startTransition(() => action(data));
};

function MadeForm({ recipeId, row }: { recipeId: string; row?: MadeByproduct }) {
  const [state, action, pending] = useActionState(saveByproduct, { error: "" });
  return <form onSubmit={submit(action)} aria-label={row ? `Edit ${row.name}` : "Add by-product"} className="grid gap-3 sm:grid-cols-2">
    <input type="hidden" name="recipeId" value={recipeId} />{row && <input type="hidden" name="id" value={row.id} />}
    <Field label="By-product name"><Input name="name" required maxLength={100} defaultValue={row?.name} placeholder="Whey" /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label="Amount per batch"><Input name="quantity" type="number" step="any" min="0" required defaultValue={row?.quantity} /></Field><Field label="By-product unit"><Input name="unit" required maxLength={40} defaultValue={row?.unit} placeholder="qt" /></Field></div>
    <Field label="Keeps for (days)"><Input name="holdLifeDays" type="number" min="0" step="1" defaultValue={row?.holdLifeDays ?? ""} /></Field>
    <Field label="How to store it"><Input name="storage" maxLength={200} defaultValue={row?.storage ?? ""} placeholder="Strain, cool, label" /></Field>
    <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : row ? "Save by-product" : "Add by-product"}</Button>{state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}</div>
  </form>;
}

function UseForm({ recipeId, row, choices }: { recipeId: string; row?: UsedByproduct; choices: ByproductChoice[] }) {
  const [state, action, pending] = useActionState(saveByproductUse, { error: "" });
  return <form onSubmit={submit(action)} aria-label={row ? `Edit ${row.name} used here` : "Use a by-product"} className="grid gap-3 sm:grid-cols-2">
    <input type="hidden" name="recipeId" value={recipeId} />
    {row ? <input type="hidden" name="byproductId" value={row.byproductId} /> : <Field label="By-product"><Select name="byproductId" required defaultValue=""><option value="" disabled>Choose one</option>{choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name} from {choice.makerName}, in {choice.unit}</option>)}</Select></Field>}
    <div className="grid grid-cols-2 gap-3"><Field label="Amount"><Input name="quantity" type="number" step="any" min="0" required defaultValue={row?.quantity} /></Field><Field label="By-product unit"><Input name="unit" required maxLength={40} defaultValue={row?.unit} placeholder="qt" /></Field></div>
    <Field label="Note"><Input name="note" maxLength={200} defaultValue={row?.note ?? ""} /></Field>
    <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : row ? "Save amount" : "Use it here"}</Button>{state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}</div>
  </form>;
}
