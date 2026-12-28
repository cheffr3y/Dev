import { moveCustomMenuSection } from "./actions";

// Up and down for one section. Each press saves the menu's whole section order.
export function SectionMoves({ customMenuId, section, first, last }: { customMenuId: string; section: string; first: boolean; last: boolean }) {
  return <form action={moveCustomMenuSection} className="flex">
    <input type="hidden" name="id" value={customMenuId} /><input type="hidden" name="section" value={section} />
    {([["up", "M4 10l4-4 4 4", first], ["down", "M4 6l4 4 4-4", last]] as const).map(([direction, path, disabled]) => <button key={direction} name="direction" value={direction} disabled={disabled}
      aria-label={`Move ${section} ${direction}`} title={`Move ${section} ${direction}`}
      className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-control hover:text-ink disabled:opacity-30"><svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg></button>)}
  </form>;
}
