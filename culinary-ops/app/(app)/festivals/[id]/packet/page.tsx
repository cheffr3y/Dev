import { buyText } from "@/lib/purchasing/shopping";
import { NOT_VERIFIED, packetAllergenCheck } from "@/lib/recipes/likely-missing-data";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintController } from "@/components/PrintController";
import { buildRecipeTree, recipeTreeSelect } from "@/components/RecipeBuild";
import { ChefCopySheets } from "@/components/ChefCopy";
import { RecipePrintSettings } from "@/components/RecipeDossier";
import { requireUser } from "@/lib/auth/session";
import { banquetRecipeSelect } from "@/lib/banquets/banquet";
import { prisma } from "@/lib/db/prisma";
import { buildFestivalProposal } from "@/lib/menus/festival-proposal";
import { allergenLabels, effectiveAllergens } from "@/lib/recipes/allergens";
import { money, num, pct } from "@/lib/recipes/costing";
import { FestivalRecipeGuide, buildEntryBatch } from "../FestivalRecipeGuide";
import { FestivalTabs } from "../FestivalTabs";
import styles from "./packet.module.css";

const packetRecipeSelect = {
  ...recipeTreeSelect,
  items: {
    ...recipeTreeSelect.items,
    select: {
      ...recipeTreeSelect.items.select,
      item: {
        select: { ...banquetRecipeSelect.items.select.item.select, ...recipeTreeSelect.items.select.item.select },
      },
    },
  },
} as const;

export default async function FestivalPacketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireUser();
  const festival = await prisma.festival.findUnique({
    where: { id },
    include: {
      venue: { select: { name: true } },
      menuItems: {
        orderBy: [{ tent: { sortOrder: "asc" } }, { sortOrder: "asc" }, { id: "asc" }],
        include: {
          tent: { select: { name: true } },
          recipe: { select: { id: true, name: true, yieldUnit: true } },
        },
      },
    },
  });
  if (!festival) notFound();

  const items = festival.menuItems;
  const recipes = items.some((item) => item.recipe)
    ? await prisma.recipe.findMany({ select: packetRecipeSelect })
    : [];
  const byId = buildRecipeTree(recipes);
  const { problems, unverified } = await packetAllergenCheck(items, byId);
  const { forecast, forecastById, plan, costByMenuItemId, completeByMenuItemId, costComplete, accounting, priceGaps, unlinkedCount } =
    buildFestivalProposal(festival, items, recipes);
  const { shoppingList } = plan;
  const date = festival.date.toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  const eventLabel = `${festival.name} · ${date}`;
  // Roadmap 5.6 chef's copy: the same batches the recipe guide prints.
  const chefRoots = items.flatMap((item) => {
    const node = item.recipeId ? byId.get(item.recipeId) : undefined;
    return node ? [{ node, totalBatches: buildEntryBatch(node, forecastById.get(item.id)?.finalPrepPortions ?? 0).batches }] : [];
  });
  const costIssues = [
    unlinkedCount > 0 && `${unlinkedCount} menu item${unlinkedCount === 1 ? "" : "s"} without a recipe`,
    priceGaps.unpriced.length > 0 && `${priceGaps.unpriced.length} missing ingredient price${priceGaps.unpriced.length === 1 ? "" : "s"}`,
    priceGaps.stale.length > 0 && `${priceGaps.stale.length} ingredient price${priceGaps.stale.length === 1 ? "" : "s"} due for review`,
    (shoppingList.unscaledRecipes.length > 0 ||
      items.some((item) => item.recipeId && (byId.get(item.recipeId)?.yieldQty ?? 0) <= 0)) &&
      "recipe quantities that need a manual yield check",
  ].filter(Boolean);

  return (
    <PrintController label="Print packet / Save PDF" problems={problems}>
    <div className={`recipe-print recipe-packet mx-auto max-w-[8.5in] ${styles.packet}`}>
      <RecipePrintSettings />
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href={`/festivals/${id}`} className="text-sm text-action hover:underline">Back to {festival.name}</Link>
      </div>
      <FestivalTabs festivalId={id} />

      <section className={styles.sheet} aria-labelledby="festival-packet-title">
        <header className="border-b-2 border-ink pb-3">
          <p className="font-mono text-xs uppercase tracking-wider text-zinc-600">Festival packet · Internal planning</p>
          <h1 id="festival-packet-title" className="mt-1 font-display text-4xl leading-tight text-ink">{festival.name}</h1>
          <p className="mt-1 text-sm text-zinc-700">{date}{festival.venue && ` · ${festival.venue.name}`}</p>
        </header>
        <h2 className={styles.sectionTitle}>Proposed menu &amp; costing</h2>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
          <Metric label="Projected revenue" value={money(forecast.totals.revenue)} />
          <Metric label={costComplete ? "All-in cost" : "All-in cost estimate"} value={money(accounting.totalCost)} />
          <Metric label={costComplete ? "Projected profit" : "Projected profit estimate"} value={money(accounting.projectedProfit)} />
          <Metric label="Net margin" value={costComplete ? pct(accounting.netMarginPct == null ? null : accounting.netMarginPct * 100) : "—"}
            detail={costComplete ? `${pct(festival.targetMarginPct * 100)} target` : "Shown once every item is fully costed"} />
        </dl>
        <p className="mt-2 text-xs text-zinc-700">
          {num(festival.expectedAttendance)} expected attendance · {pct(festival.captureRate * 100)} capture · {pct(festival.bufferPct * 100)} default prep buffer
        </p>
        {costIssues.length > 0 && (
          <p className="mt-3 border-l-2 border-watch-600 bg-watch-50 px-2 py-1.5 text-xs text-watch-950">
            <strong>Cost review needed:</strong> {costIssues.join("; ")}. Projected profit may be overstated.
          </p>
        )}
        {items.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Proposed menu costs">
              <thead>
                <tr>
                  <th scope="col">Food item / tent</th>
                  <th scope="col" className={styles.number}>Price</th>
                  <th scope="col" className={styles.number}>Sales qty</th>
                  <th scope="col" className={styles.number}>Prep qty</th>
                  <th scope="col" className={styles.number}>Revenue</th>
                  <th scope="col" className={styles.number}>Food cost</th>
                  <th scope="col" className={styles.number}>Food margin</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const row = forecastById.get(item.id)!;
                  const cost = costByMenuItemId.get(item.id), complete = completeByMenuItemId.get(item.id) === true;
                  return (
                    <tr key={item.id}>
                      <th scope="row">
                        {item.name}<span className="block text-xs font-normal text-zinc-600">{item.tent.name}</span>
                      </th>
                      <td className={styles.number}>{money(item.price, 5)}</td>
                      <td className={styles.number}>{num(row.chosenPortions)}</td>
                      <td className={styles.number}>{num(row.finalPrepPortions)}</td>
                      <td className={styles.number}>{money(row.projRevenue)}</td>
                      <td className={styles.number}>{money(cost)}{cost != null && !complete && <span className="block text-xs text-watch-800">Estimate</span>}</td>
                      <td className={styles.number}>{complete ? pct(cost != null && row.projRevenue > 0 ? (1 - cost / row.projRevenue) * 100 : null) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-zinc-600">No food items proposed yet. Add items in Menu &amp; Forecast.</p>}
        <p className="mt-3 text-xs text-zinc-700">
          Food margin is revenue less the food cost of the full prep quantity, as a share of revenue. Margins show only for fully costed items.
          All-in cost includes {money(plan.totalCost)} recipe food cost, {money(accounting.fixedCosts)} labor and event expenses, and {money(accounting.salesFees)} sales fees.
        </p>
      </section>

      <section className={`${styles.sheet} ${styles.nextSheet}`} aria-labelledby="festival-packet-allergens">
        <SectionHeader id="festival-packet-allergens" title="Menu allergen summary" eventLabel={eventLabel} />
        <p className="text-sm text-zinc-700">
          Based on recorded tags for linked recipes, ingredients, and sub-recipes. Verify product labels and cross-contact before sharing with guests.
        </p>
        {items.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Food item</th><th scope="col">Tent</th><th scope="col">Recorded allergens and dietary tags</th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">{item.name}</th>
                    <td>{item.tent.name}</td>
                    <td>
                      {unverified.has(item.id) && <strong className="block">{NOT_VERIFIED}</strong>}
                      {item.recipeId && byId.has(item.recipeId)
                        ? allergenLabels(effectiveAllergens(item.recipeId, byId)) || !unverified.has(item.id) && "None recorded — verify"
                        : "No recipe linked — verify"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-zinc-600">No food items to review.</p>}
      </section>

      <ChefCopySheets idPrefix="festival-packet" roots={chefRoots} byId={byId} eventLabel={eventLabel} orderGuideHref={`/festivals/${festival.id}/order-guide`} />

      <section className={styles.nextSheet} aria-labelledby="festival-packet-recipes">
        <SectionHeader id="festival-packet-recipes" title="Scaled recipes" eventLabel={eventLabel} />
        <FestivalRecipeGuide festival={festival} byId={byId} rowById={forecastById} inPacket />
      </section>

      {(shoppingList.itemCount > 0 || festival.weatherNotes || festival.notes) && (
        <section className={`${styles.sheet} ${styles.nextSheet}`} aria-labelledby="festival-packet-prep">
          <SectionHeader id="festival-packet-prep" title="Prep pull list & notes" eventLabel={eventLabel} />
          {shoppingList.itemCount > 0 && (
            <>
              <p className="text-sm text-zinc-700">Combined ingredient quantities for the final prep counts, before inventory and purchase pack rounding.</p>
              {shoppingList.unscaledRecipes.length > 0 && (
                <p className="mt-2 text-sm font-semibold">Verify scaling for: {shoppingList.unscaledRecipes.join(", ")}.</p>
              )}
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th scope="col">Ingredient</th><th scope="col" className={styles.number}>Prep quantity</th></tr></thead>
                  {shoppingList.categories.map((category) => (
                    <tbody key={category.category}>
                      <tr><th scope="rowgroup" colSpan={2} className="bg-zinc-100">{category.category}</th></tr>
                      {category.items.map((item) => (
                        <tr key={item.itemId}>
                          <th scope="row" className="font-normal">{item.name}</th>
                          <td className={styles.number}>{item.amounts.map((amount) => `${num(amount.qty)} ${amount.unit}${amount.buy ? ` (${buyText(amount).toLowerCase()})` : ""}`).join(" + ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            </>
          )}
          {festival.weatherNotes && <p className="mt-3 whitespace-pre-line text-sm"><strong>Weather:</strong> {festival.weatherNotes}</p>}
          {festival.notes && <p className="mt-3 whitespace-pre-line text-sm"><strong>Operating notes:</strong> {festival.notes}</p>}
        </section>
      )}
    </div>
    </PrintController>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="border border-zinc-300 px-2 py-1.5">
      <dt className="text-xs text-zinc-700">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums text-ink">{value}</dd>
      {detail && <dd className="text-xs text-zinc-600">{detail}</dd>}
    </div>
  );
}

function SectionHeader({ id, title, eventLabel }: { id: string; title: string; eventLabel: string }) {
  return (
    <header className="mb-3 border-b-2 border-ink pb-2 print:break-after-avoid">
      <p className="text-xs text-zinc-600">{eventLabel}</p>
      <h2 id={id} className="mt-1 font-display text-2xl text-ink">{title}</h2>
    </header>
  );
}
