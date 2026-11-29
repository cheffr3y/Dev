import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma";
import { promoteSpecialCosting } from "./special-promotion-data";
import type { SpecialDraft } from "./special-costing";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

test("a saved special becomes new recipes once, linked to catalog recipes, without touching anything existing (roadmap 4.5)", async () => {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  const manager = await prisma.user.findFirstOrThrow({ where: { role: "MANAGER" } });
  const stamp = Date.now();
  const butter = await prisma.item.create({ data: { name: `Promo butter ${stamp}`, unit: "lb", unitCost: 4, priceUpdatedAt: new Date() } });
  const stock = await prisma.recipe.create({ data: { name: `Promo stock ${stamp}`, prodCode: `Q${String(stamp).slice(-5)}`, yieldQty: 4, yieldUnit: "qt", items: { create: { itemId: butter.id, quantity: 1, unit: "lb" } } } });
  const stockBefore = JSON.stringify(await prisma.recipe.findUniqueOrThrow({ where: { id: stock.id }, include: { items: true, components: true } }));
  const draft: SpecialDraft = { name: `Promo pie ${stamp}`, venueId: "", menuPrice: 18, nodes: [
    { id: "special-root", name: `Promo pie ${stamp}`, yieldQty: 6, yieldUnit: "servings", lines: [
      { id: "a", kind: "recipe", sourceId: "temporary:crust", quantity: 1, unit: "each" },
      { id: "b", kind: "recipe", sourceId: stock.id, quantity: 2, unit: "qt" },
    ] },
    { id: "temporary:crust", name: `Promo crust ${stamp}`, yieldQty: 1, yieldUnit: "each", lines: [{ id: "c", kind: "ingredient", sourceId: butter.id, quantity: 8, unit: "oz" }] },
  ] };
  const id = randomUUID(), clashId = randomUUID();
  await prisma.specialCosting.create({ data: { id, userId: admin.id, name: draft.name, payload: draft, revision: 2 } });
  const created: string[] = [];
  try {
    assert.equal((await promoteSpecialCosting(prisma, manager, id, 2)).ok, false, "only the owner can promote their special");
    assert.match((await promoteSpecialCosting(prisma, admin, id, 1) as { error: string }).error, /changed since it was saved/);

    const result = await promoteSpecialCosting(prisma, admin, id, 2);
    assert.ok(result.ok); assert.equal(result.created, 2);
    const pie = await prisma.recipe.findUniqueOrThrow({ where: { id: result.recipeId }, include: { components: true, changes: true } });
    created.push(pie.id, ...pie.components.filter(c => c.childId !== stock.id).map(c => c.childId));
    assert.equal(pie.name, draft.name); assert.equal(pie.category, "Specials"); assert.equal(pie.menuPrice, 18); assert.equal(pie.yieldQty, 6);
    assert.equal(pie.components.length, 2);
    assert.ok(pie.components.some(c => c.childId === stock.id && c.quantity === 2 && c.unit === "qt"), "the catalog stock is linked, not copied");
    const crustId = pie.components.find(c => c.childId !== stock.id)!.childId;
    const crust = await prisma.recipe.findUniqueOrThrow({ where: { id: crustId }, include: { items: true } });
    assert.equal(crust.name, `Promo crust ${stamp}`); assert.deepEqual(crust.items.map(i => [i.itemId, i.quantity, i.unit]), [[butter.id, 8, "oz"]]);
    assert.match(pie.changes[0].summary, /Created from a special/);
    assert.equal(JSON.stringify(await prisma.recipe.findUniqueOrThrow({ where: { id: stock.id }, include: { items: true, components: true } })), stockBefore, "existing recipes are untouched");
    assert.equal((await prisma.specialCosting.findUniqueOrThrow({ where: { id } })).promotedRecipeId, pie.id);

    // A second click or a lost response returns the same recipe and creates nothing more.
    const count = await prisma.recipe.count();
    assert.deepEqual(await promoteSpecialCosting(prisma, admin, id, 2), { ok: true, recipeId: pie.id, created: 0 });
    assert.equal(await prisma.recipe.count(), count);

    // A special whose name is already a recipe creates nothing at all.
    await prisma.specialCosting.create({ data: { id: clashId, userId: admin.id, name: "clash", payload: { ...draft, name: "clash", nodes: [{ ...draft.nodes[0], name: stock.name }, draft.nodes[1]] } } });
    const clash = await promoteSpecialCosting(prisma, admin, clashId, 0);
    assert.equal(clash.ok, false); assert.match((clash as { error: string }).error, /already exists/);
    assert.equal(await prisma.recipe.count(), count);
  } finally {
    await prisma.specialCosting.deleteMany({ where: { id: { in: [id, clashId] } } });
    await prisma.recipeComponent.deleteMany({ where: { parentId: { in: created } } });
    await prisma.recipe.deleteMany({ where: { id: { in: created } } });
    await prisma.recipe.deleteMany({ where: { id: stock.id } });
    await prisma.item.deleteMany({ where: { id: butter.id } });
  }
});
