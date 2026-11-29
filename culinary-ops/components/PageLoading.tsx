// Roadmap 5.5: a quiet placeholder while data loads. Not used as a route-level loading.tsx: that was
// tried twice and backed out (access redirects arrived late; pages showed stale values after a save).
// Use it inside a component's own Suspense boundary instead.
export function PageLoading({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="animate-pulse">
      <span className="sr-only">{label}…</span>
      <div className="mb-6 space-y-2">
        <div className="h-8 w-64 rounded bg-stone" />
        <div className="h-4 w-96 max-w-full rounded bg-stone" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map(i => <div key={i} className="h-28 rounded-lg border border-hairline bg-canvas" />)}
      </div>
    </div>
  );
}
