import { cn } from "./ui";

/** Cost by ingredient, margin by dish: each bar is scaled to the largest value in its own list. */
export function ValueBars({ rows, label, format }: {
  label: string;
  rows: { id: string; name: string; value: number }[];
  format: (value: number) => string;
}) {
  const largest = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul aria-label={label}>
      {rows.map((row) => <li key={row.id} className="grid min-h-[38px] py-1.5 grid-cols-[minmax(6rem,9.5rem)_minmax(0,1fr)_auto] items-center gap-3">
        <span className="break-words">{row.name}</span>
        <span aria-hidden className="h-3.5 min-w-0.5 rounded-r bg-data" style={{ width: `${largest > 0 ? (Math.max(0, row.value) / largest) * 100 : 0}%` }} />
        <span className="min-w-[52px] text-right font-medium">{format(row.value)}</span>
      </li>)}
    </ul>
  );
}

const FULL_SCALE = 40; // the bar runs from 0 to 40% food cost

/**
 * Food cost against its target. `percent` is the figure the page already worked out; null means it
 * can't be known yet, which is said in words rather than drawn as an empty bar.
 */
export function FoodCostBar({ percent, target, missing = "Not costed" }: { percent: number | null; target: number; missing?: string }) {
  if (percent == null || !Number.isFinite(percent)) return <span className="text-warn">{missing}</span>;
  const place = (value: number) => `${(Math.min(FULL_SCALE, Math.max(0, value)) / FULL_SCALE) * 100}%`;
  const over = percent > target;
  return (
    <span className="relative flex items-center gap-2.5">
      <span aria-hidden className="relative h-2 min-w-12 flex-1 rounded bg-control">
        <span className={cn("absolute left-0 top-0 h-2 rounded", over ? "bg-danger-data" : "bg-data")} style={{ width: place(percent) }} />
        <span className="absolute -top-[3px] h-3.5 w-0.5 bg-ink" style={{ left: place(target) }} />
      </span>
      <span className={cn("w-[46px] text-right", over && "font-semibold text-danger")}>{percent.toFixed(1)}%{over && <span className="sr-only"> over the {target}% target</span>}</span>
    </span>
  );
}
