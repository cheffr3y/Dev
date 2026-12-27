import type { NavBadge } from "@/lib/navigation/nav";
import { cn } from "./ui";

// The number beside a page or job. Hidden from the accessible name; callers describe it with badgeText.
export function NavCount({ badge, count, dark = false }: { badge: NavBadge; count: number; dark?: boolean }) {
  if (count <= 0) return null;
  return <span aria-hidden className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
    badge === "invoices" ? "bg-paprika/90 text-white" : dark ? "bg-white/15 text-white" : "bg-stone text-zinc-700")}>{count > 999 ? "999+" : count}</span>;
}
