// Saves rows as the user leaves them. The rules that keep typing safe:
//   • one save at a time per row, in the order they were made;
//   • whatever is typed and not yet saved always wins over anything that arrives;
//   • a failed save keeps what was typed and says so.
// Values are text, as typed. This file knows nothing about React or the page.
import type { SaveState } from "@/components/SaveStatus";

type Values = Record<string, string>;
/** `version` is the saved record's last-changed time after this save. */
export type SaveReply = { ok: true; version: number } | { ok: false; error: string };
type Row = {
  draft: Values; // typed, not confirmed as saved
  settled: Record<string, { value: string; version: number }>; // saved, but the page may still hold older values
  sending: Values | null;
  next: Values | null; // left again while a save was running
  problem: string | null; // needs fixing before it can be sent
  failure: string | null; // sent, and didn't save
  saved: boolean;
  base: Values; version: number; // the page's own copy
};
export type RowView = Readonly<Row>;
const EMPTY: RowView = { draft: {}, settled: {}, sending: null, next: null, problem: null, failure: null, saved: false, base: {}, version: 0 };
export const LOST_CONNECTION = "Couldn't reach the server. Your changes are still here.";

export function rowValue(row: RowView, field: string, base: Values, version: number): string {
  if (row.draft[field] !== undefined) return row.draft[field];
  const settled = row.settled[field];
  return settled && settled.version > version ? settled.value : base[field] ?? "";
}

export function rowStatus(row: RowView): { state: SaveState; message?: string } {
  if (row.sending) return { state: "saving" };
  if (row.problem) return { state: "error", message: row.problem };
  if (row.failure) return { state: "error", message: row.failure };
  if (Object.keys(row.draft).length) return { state: "unsaved" };
  return { state: row.saved ? "saved" : "idle" };
}

export class RowSaves {
  private rows = new Map<string, RowView>();
  private listeners = new Set<() => void>();
  private waiting: Array<() => void> = [];
  private changed = false;
  /** Goes up whenever any row changes, for something that watches them all. */
  revision = 0;

  constructor(
    private send: (id: string, patch: Values) => Promise<SaveReply>,
    private same: (field: string, a: string, b: string) => boolean,
    private onSettled: () => void = () => {},
  ) {}

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  row = (id: string): RowView => this.rows.get(id) ?? EMPTY;
  private put(id: string, patch: Partial<Row>) {
    this.revision++;
    this.rows.set(id, { ...this.row(id), ...patch });
    this.listeners.forEach((listener) => listener());
  }

  type(id: string, values: Values) {
    this.put(id, { draft: { ...this.row(id).draft, ...values }, problem: null, failure: null });
  }

  /** The user left the row. `check` returns what needs fixing first, or null. */
  leave(id: string, base: Values, version: number, check: (patch: Values) => string | null) {
    this.put(id, { base, version });
    const row = this.row(id);
    const problem = check(this.changes(id, row.draft));
    if (problem) { this.put(id, { problem }); return; }
    if (row.sending) { this.put(id, { next: { ...row.draft }, problem: null }); return; }
    void this.dispatch(id, row.draft);
  }

  retry(id: string) {
    if (!this.row(id).sending) void this.dispatch(id, this.row(id).draft);
  }

  /** Dishes that are no longer on the page have nothing left to save. */
  keepOnly(ids: string[]) {
    for (const id of [...this.rows.keys()]) if (!ids.includes(id)) this.rows.delete(id);
    this.revision++;
    this.listeners.forEach((listener) => listener());
  }

  /** Something typed here is not known to be saved. */
  unsaved() { return [...this.rows.values()].some((row) => row.sending || row.next || Object.keys(row.draft).length > 0); }

  /** Resolves when no save is running. */
  settle() { return this.running() ? new Promise<void>((done) => this.waiting.push(done)) : Promise.resolve(); }

  private running() { return [...this.rows.values()].some((row) => row.sending); }

  private changes(id: string, draft: Values): Values {
    const row = this.row(id), saved = { ...row, draft: {} };
    // Typing a value back to what it was is still a change while the other value is on its way.
    return Object.fromEntries(Object.entries(draft).filter(([field, value]) => !this.same(field, value, row.sending?.[field] ?? rowValue(saved, field, row.base, row.version))));
  }

  private async dispatch(id: string, draft: Values): Promise<void> {
    const patch = this.changes(id, draft);
    if (!Object.keys(patch).length) {
      // Nothing to send. Drop drafts that match the saved value; keep any typed since.
      const row = this.row(id);
      this.put(id, { draft: Object.fromEntries(Object.entries(row.draft).filter(([field, value]) => value !== draft[field])), failure: null });
      this.finish();
      return;
    }
    this.put(id, { sending: patch, failure: null });
    let reply: SaveReply;
    try { reply = await this.send(id, patch); } catch { reply = { ok: false, error: LOST_CONNECTION }; }
    if (!this.rows.has(id)) { this.finish(); return; }
    const row = this.row(id), next = row.next;
    if (reply.ok) {
      const { version } = reply;
      this.changed = true;
      this.put(id, {
        sending: null, next: null, saved: true,
        settled: { ...row.settled, ...Object.fromEntries(Object.entries(patch).map(([field, value]) => [field, { value, version }])) },
        draft: Object.fromEntries(Object.entries(row.draft).filter(([field, value]) => patch[field] !== value)),
      });
    } else {
      this.put(id, { sending: null, next: null, failure: reply.error });
    }
    if (next) return this.dispatch(id, next);
    this.finish();
  }

  private finish() {
    if (this.running()) return;
    this.waiting.splice(0).forEach((done) => done());
    if (this.changed) { this.changed = false; this.onSettled(); }
  }
}
