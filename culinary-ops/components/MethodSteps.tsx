import { methodParts } from "@/lib/recipes/method-cues";
import { splitMethodAndNotes, splitStep } from "@/lib/recipes/method";

/** The saved method as numbered steps, with its times and temperatures in bold. The words are never changed. */
export function MethodSteps({ instructions }: { instructions: string | null }) {
  const { steps, notes } = splitMethodAndNotes(instructions);
  const text = (step: string) => methodParts(step).map((part, i) => part.strong ? <b key={i} className="font-semibold">{part.text}</b> : part.text);
  return <div>
    {!steps.length ? <p className="text-muted">No method recorded.</p> : <ol className="space-y-3.5">{steps.map((step, i) => {
      const { action, detail } = splitStep(step);
      return <li key={i} className="grid max-w-[46rem] grid-cols-[1.75rem_minmax(0,1fr)] leading-relaxed"><span className="text-muted">{i + 1}</span><span>{action && <><b className="font-semibold">{/[.!?]$/.test(action) ? action : `${action}.`}</b>{" "}</>}{text(detail)}</span></li>;
    })}</ol>}
    {notes.length > 0 && <div className="mt-6 border-t border-line pt-4"><h3 className="font-semibold">Kitchen notes</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-muted">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul></div>}
  </div>;
}
