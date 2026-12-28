import type { NavBadge } from "@/lib/navigation/nav";
import { cn } from "./ui";

// The number beside a page. Hidden from the accessible name; callers describe it with badgeText.
export function NavCount({ badge, count }: { badge: NavBadge; count: number }) {
  if (count <= 0) return null;
  return <span aria-hidden className={cn("rounded-full px-2 py-0.5 text-[13px] font-semibold leading-none",
    badge === "invoices" ? "bg-danger-bg text-danger" : "bg-control text-muted")}>{count > 999 ? "999+" : count}</span>;
}
