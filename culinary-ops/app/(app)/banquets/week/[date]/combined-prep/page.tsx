import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requirePrepUser } from "@/lib/auth/prep-session";
import { num } from "@/lib/recipes/costing";
import { dateFromParam, startOfUtcWeek, addDays, isoDate, fmtWeekRange, fmtShortDate } from "@/lib/banquets/banquet-week";
import { buildCombinedPrep, eventCount, type CombinedPrepRow } from "@/lib/banquets/combined-prep";
import { buildRecipeTree, recipeTreeSelect } from "@/components/RecipeBuild";
import { PrintController } from "@/components/PrintController";
import { PrintSpecHeader } from "@/components/PrintSpecHeader";

// One sheet for the week's shared prep: every menu item and sub-recipe is
// totalled once across events, with each event's share listed underneath.
// Event cook packets remain the per-event source for service.
export default async function WeekCombinedPrepPage({ params }: { params: Promise<{ date: string }> }) {
  await requirePrepUser();
  const { date } = await params;
  const requested = dateFromParam(date);
  if (!requested) notFound();
  const start = startOfUtcWeek(requested), end = addDays(start, 7);
  const [banquets, recipes] = await Promise.all([
    prisma.banquet.findMany({ where: { date: { gte: start, lt: end }, status: { in: ["PLANNED", "CONFIRMED"] } },
      include: { venue: true, menuItems: { orderBy: { createdAt: "asc" } } }, orderBy: [{ date: "asc" }, { name: "asc" }] }),
    prisma.recipe.findMany({ select: recipeTreeSelect }),
  ]);
  const byId = buildRecipeTree(recipes);
  const { menuItems, subRecipes, missing } = buildCombinedPrep(banquets.map(b => ({
    id: b.id,
    label: `${b.name} (${fmtShortDate(b.date)})`,
    lines: b.menuItems.map(l => ({ id: l.id, recipeId: l.recipeId, orderedQty: l.orderedQty, unit: l.unit, description: l.description })),
  })), byId);
  const week = isoDate(start);

  return <PrintController className="mx-auto max-w-[8.5in]" label="Print combined prep">
    <div className="no-print mb-5 flex flex-wrap justify-between gap-3">
      <Link className="text-gold underline" href={`/banquets/week/${week}`}>← Week overview</Link>
      <span className="flex flex-wrap gap-4"><Link className="text-gold underline" href={`/banquets/week/${week}/packet`}>Event cook packets</Link><Link className="text-gold underline" href={`/banquets/week/${week}/shopping-list`}>Combined shopping list</Link></span>
    </div>
    <PrintSpecHeader venue={[...new Set(banquets.map(b => b.venue.name))].join(" / ") || "Banquets"} title="Weekly combined prep" targetLabel={fmtWeekRange(start)} printedAt={new Date()} />
    <p className="my-3 text-sm">Each item is totalled once across {banquets.length} active {banquets.length === 1 ? "event" : "events"}. The lines under each total show which events it is for. Use the event cook packets for recipes and service.</p>
    {!!missing.length && <section className="my-4 border-2 border-watch-500 p-3 text-sm" aria-label="Prep review"><strong>Review required</strong><ul className="mt-2 list-disc pl-5">{missing.map(m => <li key={m}>{m}</li>)}</ul></section>}
    {!banquets.length && <p>No active banquets this week.</p>}
    {banquets.length > 0 && !menuItems.length && <p>No dishes entered for this week&apos;s events.</p>}
    {!!menuItems.length && <PrepTable title="Menu items" rows={menuItems} />}
    {!!subRecipes.length && <PrepTable title="Sub-recipes (build first, deepest listed first)" rows={subRecipes} />}
  </PrintController>;
}

function PrepTable({ title, rows }: { title: string; rows: CombinedPrepRow[] }) {
  return <section className="my-6" aria-label={title}>
    <h2 className="mb-2 text-xl font-semibold">{title}</h2>
    <div className="overflow-x-auto"><table className="atelier-table w-full text-left text-sm">
      <thead><tr><th>Item</th><th>Week total</th><th>For</th><th>Done / initials</th></tr></thead>
      <tbody>{rows.map(row => {
        const shared = eventCount(row);
        return <tr key={row.node.id} className="break-inside-avoid align-top">
          <td><strong>{row.node.name}</strong>{row.node.station && <span className="block text-xs">{row.node.station}</span>}
            {shared > 1 && <span className="block text-xs font-semibold">Shared by {shared} events</span>}</td>
          <td className="tabular-nums"><strong>{num(row.totalBatches * row.node.yieldQty)} {row.node.yieldUnit}</strong>
            <span className="block text-xs">{num(row.totalBatches)} × batch ({num(row.node.yieldQty)} {row.node.yieldUnit})</span>
            {row.unconverted > 0 && <span className="recipe-scaling-warning block text-xs font-semibold">Some units don&apos;t convert to the recipe yield. Check this total by hand.</span>}</td>
          <td>{row.uses.map((u, i) => <p key={i} className="mb-1 text-xs">
            {u.eventLabel}: <strong className="tabular-nums">{num(u.qty)} {u.unit}</strong>{u.via && <> · for {u.via}</>}
            {u.note && <span className="block whitespace-pre-wrap">{u.note}</span>}
          </p>)}</td>
          <td className="print-write-in min-w-28">[  ] __________</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}
