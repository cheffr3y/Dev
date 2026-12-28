import { IngredientMeasurements } from "@/components/IngredientMeasurements";
import { IngredientPriceHistory } from "@/components/IngredientPriceHistory";
import { requirePrepUser } from "@/lib/auth/prep-session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { hasRole } from "@/lib/auth/session";
import { money, num } from "@/lib/recipes/costing";
import { duplicateIngredientGroups } from "@/lib/ingredients/ingredient-cleanup";
import { IngredientFields } from "@/components/IngredientFields";
import { AllergenBadges } from "@/components/AllergenBadges";
import { Button, Card, CardHeader, LinkButton, PageHeader } from "@/components/ui";
import { updateItem } from "../actions";

export default async function IngredientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePrepUser();
  const canEdit = hasRole(user, "MANAGER");
  const [item, vendors, items] = await Promise.all([
    prisma.item.findUnique({ where: { id }, include: {
      vendor: true, recipeItems: { include: { recipe: { select: { id: true, name: true } } }, orderBy: { recipe: { name: "asc" } } },
      // Inventory and Order Guides are retired pages; their old rows are only counted.
      _count: { select: { inventoryItems: true, orderGuideLines: true, purchaseCountLines: true } },
      customMenuItems: { include: { customMenu: { select: { id: true, name: true } } } },
      festivalOnHand: { include: { festival: { select: { name: true } } } },
    } }),
    prisma.vendor.findMany({ orderBy: { name: "asc" } }),
    prisma.item.findMany({ select: { id: true, name: true } }),
  ]);
  if (!item) notFound();
  const duplicates = duplicateIngredientGroups(items).find(group => group.some(candidate => candidate.id === id))?.filter(candidate => candidate.id !== id) ?? [];
  return <div className="space-y-6">
    <Link href="/items" className="mb-4 inline-block text-sm text-action hover:underline">Back to ingredients</Link>
    <PageHeader title={item.name} subtitle={`${item.category}, ${item.vendor?.name ?? "No vendor"}, ${money(item.unitCost, 5)} / ${item.unit}`}
      action={canEdit ? <LinkButton href={`/cleanup?source=${id}#compare`}>Replace / consolidate</LinkButton> : undefined} />
    {duplicates.length > 0 && <Card className="border-watch-300 bg-watch-50 p-4"><p className="font-medium">Possible duplicates</p><div className="mt-2 flex flex-wrap gap-3">{duplicates.map(candidate => <Link key={candidate.id} href={canEdit ? `/items/merge?source=${id}&target=${candidate.id}` : `/items/${candidate.id}`} className="text-sm text-action underline">Compare {candidate.name}</Link>)}</div></Card>}
    <Card><CardHeader>Ingredient details</CardHeader>{canEdit ? <form id="ingredientForm" action={updateItem} className="space-y-5 p-5"><input type="hidden" name="id" value={item.id} /><IngredientFields item={item} vendors={vendors} /><Button type="submit">Save</Button></form> : <div className="p-5"><AllergenBadges allergens={item.allergens} /><p className="mt-3 text-sm text-zinc-500">Item # {item.sku ?? "—"}, GCODE {item.gcode ?? "—"}, pack {item.packSize ?? "—"}</p></div>}</Card>
    <IngredientMeasurements item={item} canEdit={canEdit} />
    {canEdit && <IngredientPriceHistory itemId={item.id} unit={item.unit} />}
    <div className="grid gap-5 lg:grid-cols-2">
      <Card><CardHeader>Recipes using this ingredient ({item.recipeItems.length})</CardHeader>{item.recipeItems.length ? <ul className="divide-y divide-hairline">{item.recipeItems.map(line => <li key={line.id} className="flex justify-between gap-4 p-4 text-sm"><Link href={`/recipes/${line.recipe.id}`} className="text-action hover:underline">{line.recipe.name}</Link><span className="">{num(line.quantity)} {line.unit}</span></li>)}</ul> : <p className="p-5 text-sm text-zinc-500">No current recipe uses.</p>}</Card>
      <Card><CardHeader>Other usage</CardHeader><div className="space-y-3 p-5 text-sm">
        <p>Custom menus: {item.customMenuItems.length}, purchase counts: {item._count.purchaseCountLines}, festival counts: {item.festivalOnHand.length}</p>
        {item.customMenuItems.map(line => <Link className="block text-action hover:underline" href={`/custom-menus/${line.customMenu.id}`} key={line.id}>{line.customMenu.name}</Link>)}
        {item._count.inventoryItems + item._count.orderGuideLines > 0 && <p className="text-zinc-500">Old records from the retired Inventory and Order Guide pages: {item._count.inventoryItems + item._count.orderGuideLines}. They block deleting or merging this ingredient. An admin can download and clear them on Cleanup.</p>}
        {item.festivalOnHand.map(line => <p key={line.id}>{line.festival.name}: {num(line.quantity)} {line.unit}</p>)}
      </div></Card>
    </div>
  </div>;
}
