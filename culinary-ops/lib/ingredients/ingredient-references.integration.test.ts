import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma";
import { ingredientReplacementPreview, ingredientUsageSelect, replaceIngredientRecipes } from "./ingredient-replacement";
import { inUseIngredientWhere } from "../dashboard/morning-pulse";

const url = new URL(process.env.DATABASE_URL || "postgresql://invalid");
assert.equal(process.env.PREP_DISPOSABLE_DB, "1"); assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.pathname, "/prep_workflow_test");

// Roadmap 3.7: custom-menu raw lines and purchase counts are real references.
test("an ingredient used only on a custom menu or a purchase count is never treated as unused or silently removed", async () => {
  const admin = randomUUID();
  await prisma.user.create({ data: { id: admin, email: `${admin}@refs.test`, name: "Reference admin", passwordHash: "unused", role: "ADMIN" } });
  const bun = await prisma.item.create({ data: { name: `Brioche bun ${admin}`, unit: "each", unitCost: 0.5 } });
  const counted = await prisma.item.create({ data: { name: `Counted flour ${admin}`, unit: "lb", unitCost: 1 } });
  const target = await prisma.item.create({ data: { name: `Target ${admin}`, unit: "each", unitCost: 0.5 } });
  await prisma.customMenu.create({ data: { name: `Burger night ${admin}`, items: { create: { itemId: bun.id, portionQty: 1, portionUnit: "each" } } } });
  await prisma.purchaseCount.create({ data: { fromDate: "2027-01-04", toDate: "2027-01-10", sourceIds: [], lines: { create: { itemId: counted.id, unit: "lb", onHand: 12 } } } });

  for (const item of [bun, counted]) {
    const usage = await prisma.item.findUniqueOrThrow({ where: { id: item.id }, include: { _count: { select: ingredientUsageSelect } } });
    assert.ok(Object.values(usage._count).some(count => count > 0), `${item.name} is not "unused"`);
    const preview = await prisma.$transaction(tx => ingredientReplacementPreview(tx, item.id, target.id));
    assert.ok(preview.otherUses > 0, `${item.name}: merge sees the reference`);
    await assert.rejects(replaceIngredientRecipes(prisma, { authorId: admin, sourceId: item.id, targetId: target.id, fingerprint: preview.fingerprint, removeSource: true }), /Custom menus, purchase counts/);
  }
  assert.equal(await prisma.purchaseCountLine.count({ where: { itemId: counted.id } }), 1, "Count history survives the refused removal");
  assert.equal(await prisma.item.count({ where: { AND: [{ id: bun.id }, inUseIngredientWhere] } }), 1, "A custom-menu raw ingredient is in use");
});
