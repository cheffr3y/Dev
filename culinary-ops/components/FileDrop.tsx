"use client";
import { useState, type DragEvent, type ReactNode } from "react";
import { cn } from "./ui";

/** Drag highlight for a form that takes dropped files. Spread `dropProps` on the form; the whole form is the target. */
export function useFileDrop(onDrop: (files: File[], form: HTMLFormElement) => void) {
  const [dragging, setDragging] = useState(false);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  return { dragging, dropProps: {
    onDragOver: (event: DragEvent<HTMLFormElement>) => { if (!hasFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragging(true); },
    // Moving between fields inside the form also fires dragleave; only leaving the form ends the highlight.
    onDragLeave: (event: DragEvent<HTMLFormElement>) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false); },
    onDrop: (event: DragEvent<HTMLFormElement>) => { if (!hasFiles(event)) return; event.preventDefault(); setDragging(false); onDrop(Array.from(event.dataTransfer.files), event.currentTarget); },
  } };
}

/** A dashed drop area over a real file input, so clicking, the keyboard, screen readers and tests all use the input itself. */
export function FileDropArea({ label, name, accept, dragging, chosen, onChoose, hint }: { label: string; name: string; accept: string; dragging: boolean; chosen: string[]; onChoose: (names: string[]) => void; hint: ReactNode }) {
  return <div data-dragging={dragging || undefined} className={cn("relative rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus", dragging ? "border-solid border-action bg-action/25" : "border-zinc-400 bg-stone/50 hover:border-action")}>
    <input type="file" multiple name={name} accept={accept} aria-label={label} aria-describedby={`${name}-hint`} title="" className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      onChange={event => onChoose(Array.from(event.target.files ?? [], file => file.name))} />
    {dragging ? <p className="font-medium text-ink">Let go to start scanning</p>
      : chosen.length ? <div><p className="font-medium text-ink">{chosen.length} {chosen.length === 1 ? "file" : "files"} ready</p>
        <ul className="mt-1 text-sm text-zinc-600">{chosen.map((file, index) => <li key={index} className="break-all">{file}</li>)}</ul>
        <p className="mt-2 text-sm text-action underline">Choose different files</p></div>
      : <p className="font-medium text-ink"><span className="pointer-coarse:hidden">Drop PDFs or photos here, or </span><span className="inline-block text-action underline pointer-coarse:first-letter:uppercase">choose files</span></p>}
    <p id={`${name}-hint`} className="mt-2 text-xs text-zinc-500">{hint}</p>
  </div>;
}
