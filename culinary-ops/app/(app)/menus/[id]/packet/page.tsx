import { NOT_VERIFIED, packetAllergenCheck } from "@/lib/recipes/likely-missing-data";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { loadMenuRollout } from "@/lib/menus/menu-rollout-data";
import { buildMenuRollout, PACKET_MODES, packetMode, platedServingSpec } from "@/lib/menus/menu-rollout";
import { ALLERGENS, effectiveAllergens } from "@/lib/recipes/allergens";
import { money, num, pct } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { AtelierHeader } from "@/components/AtelierHeader";
import { CostAuditStamp, CostIntegrityBanner } from "@/components/CostAudit";
import { MenuOrderGuide } from "@/components/MenuOrderGuide";
import { PrintController, PrintOptionLink } from "@/components/PrintController";
import { PrintPageRules } from "@/components/PrintSpecHeader";
import { printOptionHref, type PrintQuery } from "@/lib/printing/print-options";
import { MenuRecipeCard } from "@/components/MenuRecipeCard";
import { LocalTime } from "@/components/LocalTime";
import { ChefCopySheets } from "@/components/ChefCopy";

export default async function MenuPacket({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<PrintQuery & { mode?: string | string[] }>;
}) {
  await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [rollout, recipes] = await loadMenuRollout(id);
  if (!rollout) notFound();
  const mode = packetMode(query.mode);
  const show = (section: string) => mode === "all" || mode === section;
  const plan = buildMenuRollout(rollout, recipes);
  const byId = new Map(recipes.map(recipe => [recipe.id, recipe]));
  const { problems, unverified } = await packetAllergenCheck(plan.rows.map(row => ({ id: row.id, name: row.title, recipeId: row.recipeId })), byId);
  const printedAt = new Date();
  const renderRecipe = (recipe: typeof recipes[number], kind: "plated" | "foundation", context: string, anchor: string, openingParBatches?: number) => (
    <MenuRecipeCard key={anchor} id={anchor} recipe={recipe} kind={kind} openingParBatches={openingParBatches}
      allergenKeys={effectiveAllergens(recipe.id, byId)} printedAt={printedAt}
      context={`${context} · ${rollout.name}`} />
  );
  const header = (kicker: string) => <AtelierHeader printedAt={printedAt} title={rollout.name} venue={rollout.venue?.name ?? "Company-wide"} guests={rollout.expectedCovers} kicker={kicker} runTime="Opening par / launch preparation" />;
  return <PrintController className="atelier-packet mx-auto max-w-[8.5in] text-ink" label="Print launch packet" problems={problems}>
    <div className="no-print mb-5 space-y-3"><div className="flex justify-between gap-3"><Link href={`/menus/${id}`} className="text-sm text-gold underline">Back to rollout workspace</Link></div><nav aria-label="Launch packet sections" className="flex flex-wrap gap-2">{PACKET_MODES.map(option => <PrintOptionLink key={option.mode} href={printOptionHref(`/menus/${id}/packet?mode=${option.mode}`, query.density)} aria-current={mode === option.mode ? "page" : undefined} className={`rounded-full border border-hairline px-3 py-2 text-xs ${mode === option.mode ? "bg-[#4B1F3B] text-white" : "bg-canvas text-zinc-600"}`}>{option.label}</PrintOptionLink>)}</nav></div>
    <PrintPageRules />
    {show("costing") && <CostIntegrityBanner scope="on this menu" unpriced={plan.unpricedNames} stale={plan.staleNames} unreviewed={plan.unreviewedNames} reviewStale={plan.reviewStaleNames} />}
    <section className="atelier-cover atelier-paper print-sheet">
      {header("Menu Rollout & Launch Book")}
      <p className="font-display text-2xl italic text-gold">{rollout.subtitle || "A considered guide to opening service"}</p>
      <p className="mt-5 font-mono text-xs text-zinc-500">{rollout.status} · {plan.rows.length} dishes · {plan.dependencies.length} foundational sub-recipes · Prepared <LocalTime date={printedAt} mode="date" /></p>
      {rollout.notes && <p className="mt-6 whitespace-pre-wrap text-sm leading-relaxed">{rollout.notes}</p>}
      <h2 className="mt-8 border-b border-[#E2DDD5] pb-2 font-display text-2xl italic text-[#4B1F3B]">Table of Contents</h2>
      <ol className="mt-4 space-y-3 font-mono text-xs">{PACKET_MODES.filter(option => option.mode !== "all" && show(option.mode)).map(option => <li key={option.mode}><a href={`#${option.mode}`} className="text-[#4B1F3B]">{option.label}</a></li>)}</ol>
      {show("recipes") && <>
        <p className="mt-5 text-xs text-zinc-500">Part A shows one plated serving. Part B shows one standard batch. Opening pars inform the costing dossier.</p>
        <div className="mt-5 grid grid-cols-2 gap-6 text-xs"><section><h3 className="mb-2 font-mono uppercase text-gold">Part A · Plated Menu Builds</h3>{plan.sections.map(section => <div key={section.name} className="mb-3"><h4 className="font-semibold">{section.name}</h4><ul>{section.rows.map(row => <li key={row.id} className="mt-1"><a href={`#dish-${row.id}`}>{row.title}<span className="block font-mono text-[9px] text-zinc-500">{platedServingSpec(row.recipe) ? "1× · 1 serving" : `1× standard batch · ${num(row.recipe.yieldQty)} ${unitLabel(row.recipe.yieldUnit)} · Verify serving yield`}</span></a></li>)}</ul></div>)}</section><section><h3 className="mb-2 font-mono uppercase text-gold">Part B · Foundational Sub-Recipes</h3><ul>{plan.dependencies.map(dependency => <li key={dependency.recipe.id} className="mt-1"><a href={`#sub-${dependency.recipe.id}`}>{dependency.recipe.name}<span className="block font-mono text-[9px] text-zinc-500">1× · {num(dependency.recipe.yieldQty)} {unitLabel(dependency.recipe.yieldUnit)}</span></a></li>)}</ul></section></div>
      </>}
    </section>

    {show("costing") && <section id="costing" className="atelier-packet-section atelier-paper print-sheet">
      {header("01 // Executive Costing & Margin Dossier")}
      <div className="mb-6 grid grid-cols-3 gap-4 font-mono text-xs">{[
        ["Average menu price", money(plan.averageMenuPrice)], [`Average food cost · ${plan.validatedDishes} of ${plan.rows.length} dishes validated`, pct(plan.averageFcp)], ["Target food cost", pct(rollout.targetFcp)], ["Average margin · validated dishes", money(plan.averageMargin)],
        [plan.costComplete ? "Par-weighted food cost" : "Par-weighted food cost · shown once every dish is fully costed", pct(plan.parWeightedFcp)], [plan.costComplete ? "Opening food cost" : "Opening food cost estimate", money(plan.totalOpeningFoodCost)],
      ].map(([label, value]) => <p key={label}><span className="block text-zinc-500">{label}</span><strong className="mt-1 block text-lg font-normal text-[#4B1F3B]">{value}</strong></p>)}</div>
      {plan.sections.map(section => <section key={section.name} className="mb-6 atelier-category"><h2 className="font-display text-2xl italic text-[#4B1F3B]">{section.name}</h2><table className="atelier-table w-full text-left text-xs"><thead><tr><th>Dish</th><th>Batch</th><th>Cost / yield unit</th><th>Price</th><th>Margin</th><th>FC %</th><th>Par</th><th>Audit</th></tr></thead><tbody>{section.rows.map(row => <tr key={row.id}><td>{row.title}<span className="block text-[9px] text-zinc-500">Per {row.recipe.yieldUnit}</span></td><td>{money(row.batchCost)}{!row.costComplete && <span className="block text-[9px] text-watch-800">Estimate</span>}</td><td>{money(row.portionCost, 5)}</td><td>{money(row.effectiveMenuPrice)}</td><td>{row.costComplete ? money(row.grossMargin) : "—"}</td><td className={row.costComplete && row.fcp != null && row.fcp > rollout.targetFcp ? "text-safety-700" : "text-sage"}>{row.costComplete ? pct(row.fcp) : "—"}</td><td>{num(row.parBatches)}×</td><td>{!row.costComplete && <span className="block text-watch-800">Incomplete: {row.costBlockers[0]?.toLowerCase()}</span>}{row.priceGaps.unpriced.size > 0 && `${row.priceGaps.unpriced.size} unpriced `}{row.priceGaps.stale.size > 0 && `${row.priceGaps.stale.size} stale`}{row.costComplete && !row.priceGaps.unpriced.size && !row.priceGaps.stale.size && "✓"}</td></tr>)}</tbody></table></section>)}
      <p className="text-[10px] text-zinc-500">Margin and FC % show only for fully costed dishes; an estimate is missing a price, a convertible unit, a yield or a complete sub-recipe. Average food cost is unweighted. Par-weighted food cost is opening food cost divided by opening menu revenue for priced dishes. {plan.missingMenuPrices} dishes excluded from price-based ratios. Prices and portion costs use each recipe&apos;s saved yield unit.</p>
      {(plan.unpricedNames.length > 0 || plan.staleNames.length > 0) && <aside className="mt-5 border-l-2 border-gold bg-[#F4F1EA] p-3 text-xs"><h3 className="font-semibold">Price audit exceptions</h3>{plan.unpricedNames.length > 0 && <p className="mt-1">No price: {plan.unpricedNames.join(", ")}</p>}{plan.staleNames.length > 0 && <p className="mt-1">Stale: {plan.staleNames.join(", ")}</p>}<p className="mt-1">Update in Catalog → /items</p></aside>}
      <CostAuditStamp unpriced={plan.priceGaps.unpriced.size} stale={plan.priceGaps.stale.size} date={printedAt} />
    </section>}

    {show("order-guide") && <section id="order-guide" className="atelier-packet-section atelier-paper print-sheet">
      {header("02 // Vendor Order Guide")}
      <p className="mb-4 text-sm">{plan.guideLines.length} orderable catalog items · Grouped by vendor and category</p>
      <MenuOrderGuide plan={plan} />
    </section>}

    {show("allergens") && <section id="allergens" className="atelier-packet-section atelier-paper print-sheet">
      {header("03 // FOH & BOH Allergen & Service Study Guide")}
      <div className="overflow-x-auto"><table className="atelier-table allergen-matrix w-full text-center text-[9px]"><thead><tr><th className="text-left">Dish / Station</th>{ALLERGENS.map(allergen => <th key={allergen.key} scope="col">{allergen.label}</th>)}</tr></thead><tbody>{plan.rows.map(row => <tr key={row.id}><th scope="row" className="text-left font-medium">{row.title}{unverified.has(row.id) && <strong className="block text-[8px]">{NOT_VERIFIED}</strong>}<span className="block text-[8px] text-zinc-500">{row.recipe.station || "Kitchen"}</span></th>{ALLERGENS.map(allergen => <td key={allergen.key} aria-label={row.allergens.includes(allergen.key) ? `Contains ${allergen.label}` : `${allergen.label} not recorded`}>{row.allergens.includes(allergen.key) ? "●" : "—"}</td>)}</tr>)}</tbody></table></div>
      <p className="mt-3 text-[9px] text-zinc-500">● = recorded in the dish, an ingredient, or a nested sub-recipe. — = not recorded. Confirm substitutions and cross-contact with the chef before service.</p>
      <div className="mt-6 grid grid-cols-2 gap-5">{plan.rows.map(row => <article key={row.id} className="break-inside-avoid border-b border-[#E2DDD5] pb-3"><p className="font-mono text-[9px] uppercase text-gold">{row.section} · {row.recipe.station || "Kitchen"}</p><h2 className="font-display text-xl text-[#4B1F3B]">{row.title}</h2><p className="mt-1 text-xs leading-relaxed">{row.menuDescription || "Service description to be confirmed with the chef."}</p></article>)}</div>
    </section>}

    {show("recipes") && <ChefCopySheets idPrefix="menu-packet" standardBatch eventLabel={`${rollout.name} · ${rollout.venue?.name ?? "Company-wide"}`}
      roots={plan.rows.flatMap(row => { const node = byId.get(row.recipeId); return node ? [{ node, totalBatches: 1 }] : []; })} byId={byId} />}

    {show("recipes") && <div id="recipes" className="launch-recipe-book">
      {plan.sections.flatMap(section => section.rows.map(row => renderRecipe(byId.get(row.recipeId)!, "plated", `Part A · ${section.name} · Plated Menu Builds`, `dish-${row.id}`, row.parBatches)))}
      {plan.dependencies.map(dependency => renderRecipe(byId.get(dependency.recipe.id)!, "foundation", `Part B · Foundational Sub-Recipes & Mise en Place · Used in: ${dependency.usedIn.join(", ")}`, `sub-${dependency.recipe.id}`))}
    </div>}
  </PrintController>;
}
