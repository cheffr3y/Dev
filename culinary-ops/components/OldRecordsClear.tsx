"use client";
import { useState } from "react";
import { ConfirmSubmitButton } from "./ConfirmSubmitButton";

// Export, then clear (roadmap 3.6): Clear unlocks once the CSV download has been started on this page.
export function OldRecordsClear({ action, inventory, guides, lines }: {
  action: (formData: FormData) => Promise<void>; inventory: number; guides: number; lines: number;
}) {
  const [downloaded, setDownloaded] = useState(false);
  const total = inventory + guides + lines;
  return <form action={action} className="flex flex-wrap items-center gap-3">
    <input type="hidden" name="inventory" value={inventory} />
    <input type="hidden" name="guides" value={guides} />
    <input type="hidden" name="lines" value={lines} />
    <a href="/cleanup/old-records" download onClick={() => setDownloaded(true)}
      className="inline-flex min-h-10 items-center rounded-md border border-hairline bg-canvas px-3 text-sm font-medium hover:border-ink">
      1. Download CSV
    </a>
    <ConfirmSubmitButton variant="danger" disabled={!downloaded}
      message={`Delete all ${total} old Inventory and Order Guide records? Make sure the CSV downloaded and opens. This can't be undone.`}>
      2. Clear {total} old records
    </ConfirmSubmitButton>
    {!downloaded && <span className="text-xs text-zinc-500">Clear unlocks after you download.</span>}
  </form>;
}
