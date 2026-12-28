import { packetAllergenCheck } from "@/lib/recipes/likely-missing-data";
import { loadBanquetRevision } from "@/lib/banquets/banquet-baseline-data";
import { AtelierHeader } from "@/components/AtelierHeader";
import { BanquetSetupPacket } from "@/components/BanquetSetupSheet";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { num, componentBatchFactor } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { PrintController } from "@/components/PrintController";
import { PrintPageRules } from "@/components/PrintSpecHeader";
import { ProductionJobQr } from "@/components/ProductionJobQr";
import { jobScanHref } from "@/lib/production/production-job-options";
import { LocalTime } from "@/components/LocalTime";
import { ChefCopySheets } from "@/components/ChefCopy";
import { buildBanquetPlan, banquetRecipeSelect } from "@/lib/banquets/banquet";
import { RecipeReferences } from "@/components/RecipeReferences";
import { buildRecipeReferences, type RecipeReferencePlan } from "@/lib/recipes/recipe-references";
import {
  RecipeBuildCard,
  buildRecipeTree,
  recipeTreeSelect,
  type RecipeTreeNode,
} from "@/components/RecipeBuild";

// Banquet cook packet — one printable artifact per banquet. Every dish on the
// BEO is scaled to its ordered count. Immediate sub-recipes stay inline;
// deeper supporting recipes are scaled and collected at the back.

function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

export default async function BanquetCookPacketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireUser();

  const [banquet, recipeRows, planRows] = await Promise.all([
    prisma.banquet.findUnique({
      where: { id },
      include: {
        venue: true,
        menuItems: {
          include: { recipe: { select: { id: true, name: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    // Full catalog so sub-recipes can be nested to any depth, independent of the
    // menu-item include depth.
    prisma.recipe.findMany({ select: recipeTreeSelect }),
    prisma.recipe.findMany({ select: banquetRecipeSelect }),
  ]);
  if (!banquet) notFound();

  const byId = buildRecipeTree(recipeRows);

  const { problems } = await packetAllergenCheck(banquet.menuItems.map((line) => ({ id: line.id, name: line.recipe.name, recipeId: line.recipeId })), byId);

  // Batch math per dish happens up front so shared sub-recipe demand can be
  // totalled across the whole packet before anything renders.
  const dishes = banquet.menuItems.flatMap((mi) => {
    const node = byId.get(mi.recipeId);
    if (!node) return [];
    const { batches, converted } = componentBatchFactor(mi.orderedQty, mi.unit, node.yieldQty, node.yieldUnit);
    return [{ menuItem: mi, node, batches, converted }];
  });
  // Roadmap 5.6 chef's copy: the order list uses the same planner as the prep sheet.
  const { shoppingList } = buildBanquetPlan(banquet.menuItems.map((mi) => ({ recipeId: mi.recipeId, recipeName: mi.recipe.name, orderedQty: mi.orderedQty, unit: mi.unit })), planRows);
  const eventLabel = `${banquet.name} · ${fmtDate(banquet.date)} · ${banquet.venue.name}${banquet.timeLabel ? ` · ${banquet.timeLabel}` : ""}${banquet.guestCount > 0 ? ` · ${banquet.guestCount} guests` : ""}`;
  const references = buildRecipeReferences(
    dishes.map((d) => ({ node: d.node, totalBatches: d.batches })),
    byId,
  );

  return (
    <PrintController allowRevisions className="recipe-print recipe-packet atelier-packet mx-auto max-w-[8.5in]" label="Print cook packet" problems={problems}>
      <div className="no-print mb-5 flex items-center justify-between gap-3">
        <Link href={`/banquets/${banquet.id}`} className="text-sm text-action hover:underline">
          ← Back to banquet
        </Link>
        <div className="flex items-center gap-2">
          <Link href={`/banquets/${banquet.id}/setup`} className="text-sm text-action hover:underline">Setup & vessel pull</Link>
          <Link href={`/banquets/${banquet.id}/prep-sheet`} className="text-sm text-action hover:underline">
            Prep sheet
          </Link>
        </div>
      </div>

      <PrintPageRules />
      <BanquetSetupPacket revisionData={await loadBanquetRevision(id)} banquet={banquet} menu={banquet.menuItems.map(m => ({
        id: m.id, name: m.recipe.name, orderedQty: m.orderedQty, unit: m.unit,
      }))} />
      {banquet.menuItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-6 py-12 text-center">
          <p className="text-sm font-medium text-zinc-600">No dishes to build.</p>
          <p className="mt-1 text-sm text-zinc-500">Add food lines to the banquet to build the cook packet.</p>
        </div>
      ) : (
        <div className="recipe-packet-content">
          <div className="atelier-paper print-sheet"><AtelierHeader printedAt={new Date()} title={banquet.name} venue={banquet.venue.name} date={banquet.date} dateLabel={fmtDate(banquet.date)} guests={banquet.guestCount} runTime={banquet.timeLabel} kicker="Banquet Cook Packet" /><p className="text-sm text-zinc-500">{banquet.menuItems.length} dishes · {references.size} deeper recipe references · Scaled to ordered counts.</p></div>

          <ChefCopySheets idPrefix="banquet-packet" roots={dishes.map((d) => ({ node: d.node, totalBatches: d.batches }))} byId={byId} eventLabel={eventLabel} shoppingList={shoppingList} />

          <div className="recipe-packet-builds mt-8 space-y-8 print:break-before-page">
            {dishes.map((d) => (
              <DishEntry
                key={d.menuItem.id}
                node={d.node}
                lineId={d.menuItem.id}
                batches={d.batches}
                converted={d.converted}
                description={d.menuItem.description}
                orderedQty={d.menuItem.orderedQty}
                unit={d.menuItem.unit}
                byId={byId}
                references={references}
                eventLabel={eventLabel}
              />
            ))}
          </div>

          <RecipeReferences references={references} byId={byId} />

          <p className="no-print mt-10 border-t border-zinc-200 pt-4 text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            Printed <LocalTime date={new Date()} mode="date" /> · Each dish scaled to its ordered count · angryshallot
          </p>
        </div>
      )}
    </PrintController>
  );
}

// One BEO food line, scaled to its ordered count.
function DishEntry({ node, lineId, batches, converted, description, orderedQty, unit, byId, references, eventLabel }: {
  node: RecipeTreeNode; lineId: string; batches: number; converted: boolean; description: string | null;
  orderedQty: number; unit: string; byId: Map<string, RecipeTreeNode>;
  references: RecipeReferencePlan; eventLabel: string;
}) {
  return <RecipeBuildCard node={node} byId={byId} totalBatches={batches}
    projectCode={<ProductionJobQr href={jobScanHref({ kind: "BANQUET", lineId })} />}
    compact={false} depth={0} stack={new Set()} references={references}
    context={<>
      <p className="font-medium text-[#4B1F3B]">{eventLabel}</p>
      <p className="mt-1">Ordered: <span className="font-mono tabular-nums">{num(orderedQty)} {unitLabel(unit)}</span>{description ? ` · ${description}` : ""}</p>
      {!converted && <p className="recipe-scaling-warning mt-2 border-l-2 border-gold bg-[#F4F1EA] p-2 font-semibold">Ordered units don&apos;t convert to the base yield unit — verify the batch size manually.</p>}
    </>} />;
}
