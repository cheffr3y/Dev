"use client";

import { useEffect, useRef } from "react";
import { Button } from "./ui";

export type Question = { title: string; body: string; lines: { id: string; name: string; text?: string; warn?: string }[]; yes: string; run: () => void };

/** Asks before a change that covers several records, and names every one of them. */
export function AskDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; if (element && !element.open) element.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby="ask-dialog-title" onClose={onClose} className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-hairline bg-canvas p-5 text-ink shadow-2xl backdrop:bg-ink/40">
    <h2 id="ask-dialog-title" className="font-display text-xl">{question.title}</h2>
    <p className="mt-2 text-sm text-zinc-600">{question.body}</p>
    <ul className="mt-3 max-h-[45vh] divide-y divide-hairline overflow-y-auto rounded border border-hairline text-sm" tabIndex={0} aria-label="What this changes">
      {question.lines.map((line) => <li key={line.id} className="px-3 py-2"><span className="font-medium">{line.name}</span>{line.text && <span className="block text-xs text-zinc-600">{line.text}</span>}{line.warn && <span className="block text-xs font-medium text-watch-800">{line.warn}</span>}</li>)}
    </ul>
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <Button type="button" variant="secondary" autoFocus onClick={() => dialog.current?.close()}>Cancel</Button>
      <Button type="button" onClick={() => { dialog.current?.close(); question.run(); }}>{question.yes}</Button>
    </div>
  </dialog>;
}
