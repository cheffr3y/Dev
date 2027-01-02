import type { ReactNode } from "react";
import { axis, placeLabels } from "@/lib/menus/event-numbers";
import { marginGaps, soldPoints, wholeDollars, type RecapRow } from "@/lib/menus/custom-menu-recap";
import { money, num, pct } from "@/lib/recipes/costing";

// Drawn on the server as plain SVG, so the screen and the PDF are the same picture. Every number here
// is also in the dish table. Shape and side carry the meaning; color only repeats it.
const INK = "var(--color-ink)", QUIET = "var(--color-zinc-600)", RULE = "var(--color-zinc-300)", DATA = "var(--color-data)", OVER = "var(--color-danger-data)", PAPER = "white";
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

function Figure({ title, note, children }: { title: string; note: ReactNode; children: ReactNode }) {
  return <figure className="min-w-0 break-inside-avoid">
    <figcaption><h2 className="text-base font-semibold text-ink">{title}</h2><p className="mb-2 mt-0.5 text-xs text-zinc-600">{note}</p></figcaption>
    {children}
  </figure>;
}

const Mark = ({ over, x, y, r = 5.5 }: { over: boolean; x: number; y: number; r?: number }) => over
  ? <rect x={x - r} y={y - r} width={r * 2} height={r * 2} transform={`rotate(45 ${x} ${y})`} fill={OVER} stroke={PAPER} strokeWidth={2} />
  : <circle cx={x} cy={y} r={r + 0.5} fill={DATA} stroke={PAPER} strokeWidth={2} />;

const PLOT = { left: 38, top: 6, width: 400, height: 480 };
const CORNERS = [{ text: "Earned well, sold less", right: false, top: true }, { text: "Popular, earned well", right: true, top: true }, { text: "Popular, earned less", right: true, top: false }];

/** Plates sold across, margin a plate up: the menu page's chart, with what really happened. */
function SoldPlot({ rows, target }: { rows: RecapRow[]; target: number }) {
  const { points, averageSold, averageMargin } = soldPoints(rows, target);
  const across = axis(points.map((point) => point.sold * 1.08)), up = axis(points.map((point) => point.margin * 1.12));
  const x = (value: number) => (value - across.from) / (across.to - across.from) * PLOT.width, y = (value: number) => (value - up.from) / (up.to - up.from) * PLOT.height;
  const captions = CORNERS.map(({ text, right, top }) => { const wide = text.length * 6.6 + 10; return { left: right ? PLOT.width - wide : 0, right: right ? PLOT.width : wide, bottom: top ? PLOT.height - 24 : 0, top: top ? PLOT.height : 24 }; });
  const labels = placeLabels(points.map((point) => ({ id: point.id, label: cut(point.title, 22), x: x(point.sold), y: y(point.margin) })), PLOT, null, captions);
  const unnamed = points.filter((point) => !labels.has(point.id));
  const px = (value: number) => PLOT.left + value, py = (value: number) => PLOT.top + PLOT.height - value;
  const limit = pct(target).replace(".0%", "%");
  return <Figure title="What sold against what it earned" note={<span className="inline-flex flex-wrap gap-x-4">
    {[false, true].map((over) => <span key={String(over)} className="inline-flex items-center gap-1.5"><svg aria-hidden width="14" height="14"><Mark over={over} x={7} y={7} r={4} /></svg>{over ? `Over ${limit}` : `At or under ${limit} food cost`}</span>)}
  </span>}>
    <svg role="img" aria-label={`Plates sold against margin a plate, for ${points.length} dishes. The numbers are in the dish table.`} viewBox={`0 0 ${PLOT.left + PLOT.width + 2} ${PLOT.top + PLOT.height + 24}`} className="w-full" fontSize={13}>
      <path d={`M${px(0)} ${PLOT.top}V${py(0)}H${px(PLOT.width)}`} fill="none" stroke={RULE} />
      {up.ticks.map((tick) => <text key={tick} x={PLOT.left - 6} y={Math.max(PLOT.top + 10, py(y(tick)) + 4)} textAnchor="end" fill={QUIET}>{wholeDollars(tick)}</text>)}
      <text x={px(0)} y={py(0) + 18} fill={QUIET}>{across.from} sold</text><text x={px(PLOT.width)} y={py(0) + 18} textAnchor="end" fill={QUIET}>{across.to} sold</text>
      {captions.map((_, i) => { const { text, right, top } = CORNERS[i]; return <text key={text} x={px(right ? PLOT.width - 6 : 6)} y={top ? PLOT.top + 14 : py(0) - 8} textAnchor={right ? "end" : "start"} fill={QUIET} fontSize={12}>{text}</text>; })}
      <path d={`M${px(x(averageSold))} ${PLOT.top}V${py(0)}M${px(0)} ${py(y(averageMargin))}H${px(PLOT.width)}`} stroke={QUIET} strokeWidth={1} strokeDasharray="5 4" opacity={0.6} />
      {points.map((point) => <g key={point.id}><title>{`${point.title}: ${num(point.sold)} sold, ${money(point.margin)} margin a plate`}</title><Mark over={point.over} x={px(x(point.sold))} y={py(y(point.margin))} /></g>)}
      {points.map((point) => { const spot = labels.get(point.id); return spot && <text key={point.id} x={px(spot.x)} y={py(spot.y) + 4.5} textAnchor="middle" fill={INK}>{cut(point.title, 22)}</text>; })}
    </svg>
    <p className="mt-1 text-xs text-zinc-600">Dashed lines are the averages: {averageSold.toFixed(0)} sold a dish, {money(averageMargin)} margin a plate.{unnamed.length > 0 && ` No room to name ${unnamed.map((point) => `${point.title} (${num(point.sold)} sold, ${money(point.margin)})`).join(", ")}.`}</p>
  </Figure>;
}

/** Each dish's share of the gap between projected and actual margin. The bars add up to the headline. */
function GapBars({ rows }: { rows: RecapRow[] }) {
  const { bars, total } = marginGaps(rows);
  const NAME = 152, LABEL = 48, WIDTH = 438, ROW = 27;
  const low = Math.min(0, ...bars.map((bar) => bar.gap)), high = Math.max(0, ...bars.map((bar) => bar.gap));
  const room = WIDTH - NAME - LABEL * 2, scale = room / Math.max(1, high - low), zero = NAME + LABEL - low * scale;
  const signed = (gap: number) => `${Math.round(gap) > 0 ? "+" : ""}${wholeDollars(gap)}`;
  return <Figure title="Where margin beat or missed projection" note={`Gross margin by dish against projection. Together they make the ${signed(total)} difference.`}>
    <svg role="img" aria-label="Gross margin by dish against projection. The numbers are in the dish table." viewBox={`0 0 ${WIDTH} ${bars.length * ROW + 4}`} className="w-full" fontSize={13}>
      {bars.map((bar, i) => { const middle = i * ROW + ROW / 2 + 2, wide = Math.abs(bar.gap) * scale, over = bar.gap >= 0, round = Math.min(4, wide / 2), d = over ? 1 : -1;
        return <g key={bar.id}><title>{`${bar.title}: ${signed(bar.gap)} margin against projection`}</title>
          <text x={0} y={middle + 4.5} fill={INK}>{cut(bar.title, 22)}</text>
          {wide > 0 && <path d={`M${zero} ${middle - 7}h${d * (wide - round)}q${d * round} 0 ${d * round} ${round}v${14 - round * 2}q0 ${round} ${-d * round} ${round}H${zero}z`} fill={DATA} />}
          <text x={zero + d * (wide + 6)} y={middle + 4.5} textAnchor={over ? "start" : "end"} fill={INK}>{signed(bar.gap)}</text>
        </g>; })}
      <path d={`M${zero} 0V${bars.length * ROW + 4}`} stroke={QUIET} />
    </svg>
  </Figure>;
}

export function RecapCharts({ rows, target }: { rows: RecapRow[]; target: number }) {
  return <div className="mt-5 grid gap-6 sm:grid-cols-2 print:mt-4 print:grid-cols-2 print:gap-5"><SoldPlot rows={rows} target={target} /><GapBars rows={rows} /></div>;
}
