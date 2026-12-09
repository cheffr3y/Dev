import { pulseDates } from "../dashboard/morning-pulse";

export type CommandAction = {
  kind: "action"; id: string; name: string; meta: string; href: string;
  behavior?: "download"; keywords: string;
};

export function commandActions(role: "ADMIN" | "MANAGER" | "STAFF", now = new Date()): CommandAction[] {
  const { week } = pulseDates(now);
  const actions: CommandAction[] = [{
    kind: "action", id: "print-banquet-week", name: "Print This Week’s Banquet Packet", meta: "Print · Mon–Sun",
    href: `/banquets/week/${week}/packet?print=1`, keywords: "beo weekly kitchen clipboard",
  }];
  // Prep accounting, closeout and Daily Prep actions were removed with the commissary (2026-11-29).
  if (role !== "STAFF") actions.push({
    kind: "action", id: "merge-items", name: "Merge Duplicate Items", meta: "Review & compare",
    href: "/cleanup#duplicates", keywords: "ingredients cleanup consolidation",
  }, {
    kind: "action", id: "new-recipe", name: "New Recipe", meta: "Create",
    href: "/recipes?new=1#new-recipe", keywords: "add build dish",
  }, {
    kind: "action", id: "new-custom-menu", name: "New Custom Menu", meta: "Create",
    href: "/custom-menus", keywords: "one-off event banquet pop-up costing packet bbq",
  });
  if (role === "ADMIN") actions.push({
    kind: "action", id: "import-recipe", name: "Import Recipe", meta: "Paste agent JSON",
    href: "/recipes/import", keywords: "paste json agent ai recipe add new",
  });
  actions.push({
    kind: "action", id: "cleanup", name: "Open Cleanup", meta: "Allergens · prices · duplicates · units",
    href: "/cleanup", keywords: "needs attention review allergen label stale price duplicate category units method data fix",
  });
  return actions;
}
