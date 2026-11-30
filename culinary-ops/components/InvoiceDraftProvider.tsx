"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { emptyReviewDraft, serializeReviewDraft, ReviewDraftConflict, ReviewDraftSaver, type DraftSaveState, type ReviewDraft, type SavedReviewDraft } from "@/lib/invoices/review-draft";
import { SaveStatus } from "./SaveStatus";

type DraftContext = { draft: ReviewDraft; update: (change: (previous: ReviewDraft) => ReviewDraft) => void; flush: () => Promise<void>; recovered: boolean; abandon: () => void };
const Context = createContext<DraftContext | null>(null);
export function useInvoiceDraft() {
  const context = useContext(Context);
  if (!context) throw new Error("Invoice review needs its draft provider.");
  return context;
}

export function InvoiceDraftLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const { flush } = useInvoiceDraft();
  const router = useRouter();

  return (
    <Link href={href} className={className} onNavigate={event => {
      event.preventDefault();
      // The provider shows retry or conflict recovery if the save fails.
      void flush().then(() => router.push(href), () => {});
    }}>
      {children}
    </Link>
  );
}

// `done`: the invoice is approved, so its review draft has nothing left to save. Saving it anyway raced
// with the previous page's last save and could leave links stuck behind a draft conflict.
export function InvoiceDraftProvider({ documentId, sourceRevision, initial, done = false, children }: { documentId: string; sourceRevision: number; initial: SavedReviewDraft; done?: boolean; children: ReactNode }) {
  const [draft, setDraft] = useState(() => initial?.payload.sourceRevision === sourceRevision ? initial.payload : { ...emptyReviewDraft(sourceRevision), supplier: initial?.payload.supplier ?? "", date: initial?.payload.date ?? "", venue: initial?.payload.venue ?? "" });
  const current = useRef(draft);
  const [recovered] = useState(() => !!initial && initial.payload.sourceRevision === sourceRevision && (!!initial.payload.rows.length || !!initial.payload.manual));
  const [save, setSave] = useState<{ state: DraftSaveState; message?: string }>({ state: "saved" });
  const [saver] = useState(() => new ReviewDraftSaver(draft, initial?.revision ?? 0, async (payload, expectedRevision) => {
    const response = await fetch("/api/invoice-review-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentId, expectedRevision, payload }), signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    if (response.status === 409) throw new ReviewDraftConflict(result.error);
    if (!response.ok || !result.ok) throw new Error(result.error || "Draft could not be saved. Retry to keep your changes.");
    return result.revision;
  }, (state, message) => setSave({ state, message }), done));
  const update = useCallback((change: (previous: ReviewDraft) => ReviewDraft) => {
    const next = change(current.current);
    if (serializeReviewDraft(next) === serializeReviewDraft(current.current)) return;
    current.current = next;
    saver.set(next);
    setDraft(next);
  }, [saver]);
  useEffect(() => {
    const timer = setTimeout(() => { if (saver.unsaved) void saver.flush().catch(() => {}); }, 400);
    return () => clearTimeout(timer);
  }, [draft, saver]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (saver.unsaved) { event.preventDefault(); event.returnValue = ""; } };
    const leaving = () => { void saver.flush().catch(() => {}); };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", leaving);
    return () => { window.removeEventListener("beforeunload", warn); window.removeEventListener("pagehide", leaving); leaving(); };
  }, [saver]);
  const failed = save.state === "error" || save.state === "conflict";
  return <Context.Provider value={{ draft, update, flush: () => saver.flush(), recovered, abandon: () => saver.abandon() }}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="Invoice draft status">
      <SaveStatus state={save.state}
        message={failed ? save.message : save.state === "saved" ? saver.hasSaved ? "Draft saved to your account" : "No unsaved draft changes" : save.state === "saving" ? "Saving draft…" : "Unsaved draft changes"}
        onRetry={save.state === "conflict" ? () => window.location.reload() : () => { void saver.flush().catch(() => {}); }}
        retryLabel={save.state === "conflict" ? "Reload saved draft" : "Retry draft save"} />
    </div>
    {children}
  </Context.Provider>;
}
