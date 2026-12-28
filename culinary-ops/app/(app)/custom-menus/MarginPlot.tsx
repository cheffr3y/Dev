"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui";
import { axis, placeLabels } from "@/lib/menus/event-numbers";
import { money, pct } from "@/lib/recipes/costing";

export type PlotDish = { id: string; name: string; orders: number; margin: number; over: boolean };
const HEIGHT = 420;
const short = (name: string) => { const text = name.split(",")[0]; return text.length > 20 ? `${text.slice(0, 19).trimEnd()}…` : text; };

const captions = [{ text: "Earns well, sells less", right: false, top: true }, { text: "Popular, earns well", right: true, top: true }, { text: "Popular, earns less", right: true, top: false }];
const corner = ({ text, right, top }: (typeof captions)[number], width: number) => {
  const wide = text.length * 6.6 + 10;
  return { left: right ? width - wide : 0, right: right ? width : wide, bottom: top ? HEIGHT - 24 : 0, top: top ? HEIGHT : 24 };
};

/** Orders across, margin a plate up. The dish list beside it holds the same numbers as a table. */
export function MarginPlot({ dishes, target, chosen, onChoose, averageOrders, averageMargin }: {
  dishes: PlotDish[]; target: number; chosen: string | null; onChoose: (id: string) => void; averageOrders: number | null; averageMargin: number | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(400);
  const [near, setNear] = useState<string | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const across = axis(dishes.map((dish) => dish.orders * 1.08)), up = axis(dishes.map((dish) => dish.margin * 1.12));
  const x = (value: number) => (value - across.from) / (across.to - across.from), y = (value: number) => (value - up.from) / (up.to - up.from);
  const places = JSON.stringify(dishes.map((dish) => [dish.id, short(dish.name), x(dish.orders), y(dish.margin)]));
  const labels = useMemo(() => placeLabels((JSON.parse(places) as [string, string, number, number][]).map(([id, label, px, py]) => ({ id, label, x: px * width, y: py * HEIGHT })), { width, height: HEIGHT }, chosen, captions.map((one) => corner(one, width))), [places, width, chosen]);
  const says = (dish: PlotDish) => `${dish.name}, ${dish.orders} orders, ${money(dish.margin)} margin a plate${dish.over ? ", over target" : ""}`;
  const told = dishes.find((dish) => dish.id === (near ?? chosen));
  const limit = pct(target).replace(".0%", "%");
  return <figure className="mt-1">
    <figcaption className="mb-4 flex flex-wrap gap-x-[18px] gap-y-1 text-sm text-muted">
      <span className="inline-flex items-center gap-[7px]"><span aria-hidden className="size-2.5 rounded-full bg-data" />At or under {limit} food cost</span>
      <span className="inline-flex items-center gap-[7px]"><span aria-hidden className="size-2.5 rotate-45 bg-danger-data" />Over {limit}</span>
    </figcaption>
    <div className="grid grid-cols-[38px_minmax(0,1fr)]">
      <div aria-hidden className="relative text-[13px] text-muted" style={{ height: HEIGHT }}>{up.ticks.map((tick) => <span key={tick} className="absolute translate-y-1/2" style={{ bottom: `${y(tick) * 100}%` }}>{tick < 0 ? "−" : ""}${Math.abs(tick)}</span>)}</div>
      <div ref={box} role="group" aria-label="Orders against margin a plate" className="relative rounded-md border-b border-l border-field-line bg-surface" style={{ height: HEIGHT }} onMouseLeave={() => setNear(null)}>
        {captions.map((one) => <span key={one.text} aria-hidden className={cn("absolute text-[13px] text-muted", one.right ? "right-2" : "left-2", one.top ? "top-1.5" : "bottom-1.5")}>{one.text}</span>)}
        {averageMargin != null && <span aria-hidden className="absolute inset-x-0 border-t border-dashed border-field-line" style={{ bottom: `${y(averageMargin) * 100}%` }} />}
        {averageOrders != null && <span aria-hidden className="absolute inset-y-0 border-l border-dashed border-field-line" style={{ left: `${x(averageOrders) * 100}%` }} />}
        {dishes.map((dish) => { const on = dish.id === chosen; return <button key={dish.id} type="button" aria-label={says(dish)} aria-pressed={on} onClick={() => onChoose(dish.id)} onMouseEnter={() => setNear(dish.id)} onFocus={() => setNear(dish.id)} onBlur={() => setNear(null)}
          className={cn("absolute grid size-11 -translate-x-1/2 translate-y-1/2 place-items-center motion-safe:transition-[bottom] motion-safe:duration-150", on && "z-10")} style={{ left: `${x(dish.orders) * 100}%`, bottom: `${y(dish.margin) * 100}%` }}>
          <span aria-hidden className={cn(dish.over ? "rotate-45 bg-danger-data" : "rounded-full bg-data", on ? "size-[17px] shadow-[0_0_0_3px_var(--color-surface),0_0_0_5px_var(--color-ink)]" : "size-3 shadow-[0_0_0_2px_var(--color-surface)]")} />
        </button>; })}
        {dishes.map((dish) => { const spot = labels.get(dish.id); return spot && <span key={dish.id} aria-hidden className={cn("pointer-events-none absolute -translate-x-1/2 translate-y-1/2 whitespace-nowrap text-[13px]", dish.id === chosen && "z-10 rounded bg-surface/85 px-0.5 font-semibold")} style={{ left: spot.x, bottom: spot.y }}>{short(dish.name)}</span>; })}
      </div>
      <span />
      <div aria-hidden className="flex justify-between pt-1.5 text-[13px] text-muted"><span>{across.from} orders</span><span>{across.to} orders</span></div>
    </div>
    <p className="mt-3 min-h-10 text-sm">{told ? <><strong className="font-semibold">{told.name}</strong>: {told.orders} orders, {money(told.margin)} margin a plate.</> : "Point at a dish to see its numbers."} <span className="text-muted">Dashed lines are the averages: {averageOrders?.toFixed(0)} orders a dish{averageMargin != null && <>, {money(averageMargin)} a plate</>}.</span></p>
  </figure>;
}
