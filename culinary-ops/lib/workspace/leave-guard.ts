// A page with unsaved work can ask to be checked before the app moves on. Links and forms are caught
// by the page itself; code that navigates on its own (⌘K) asks here first.
type Guard = () => Promise<boolean>;
let guard: Guard | null = null;

export function guardLeaving(next: Guard) {
  guard = next;
  return () => { if (guard === next) guard = null; };
}
export const canLeave: Guard = () => (guard ? guard() : Promise.resolve(true));
