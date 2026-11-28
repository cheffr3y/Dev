// Shown instantly while the next page loads (roadmap 5.5), so a slow page never looks
// frozen and invites a second click. Neutral blocks only; no fake numbers.
export default function Loading() {
  return <div role="status" aria-live="polite" aria-busy="true" className="animate-pulse space-y-5 no-print">
    <span className="sr-only">Loading…</span>
    <div className="space-y-2">
      <div className="h-8 w-56 rounded-md bg-stone" />
      <div className="h-4 w-80 max-w-full rounded bg-stone/70" />
    </div>
    <div className="grid gap-5 xl:grid-cols-2">
      {[0, 1, 2, 3].map(index => <div key={index} className="h-40 rounded-lg border border-hairline bg-canvas" />)}
    </div>
  </div>;
}
