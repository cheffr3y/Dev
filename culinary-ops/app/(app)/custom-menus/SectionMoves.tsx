import { moveCustomMenuSection } from "./actions";

// Up and down for one section. Each press saves the menu's whole section order.
export function SectionMoves({ customMenuId, section, first, last }: { customMenuId: string; section: string; first: boolean; last: boolean }) {
  return <form action={moveCustomMenuSection} className="flex gap-1">
    <input type="hidden" name="id" value={customMenuId} /><input type="hidden" name="section" value={section} />
    {([["up", "↑", first], ["down", "↓", last]] as const).map(([direction, arrow, disabled]) => <button key={direction} name="direction" value={direction} disabled={disabled}
      aria-label={`Move ${section} ${direction}`} title={`Move ${section} ${direction}`}
      className="flex size-7 items-center justify-center rounded-md border border-hairline bg-canvas text-sm text-ink hover:border-zinc-400 disabled:opacity-40">{arrow}</button>)}
  </form>;
}
