// Roadmap 5.5: a quiet placeholder while a section's data loads. Used only by sections every
// signed-in role may open (the app layout has already checked sign-in on the server), so no access
// redirect can arrive after it has shown. Sections with role-limited pages or old-link forwarders
// deliberately have no loading screen.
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
