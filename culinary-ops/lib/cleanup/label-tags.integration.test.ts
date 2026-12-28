import test, { after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db/prisma";
import { acceptSuggestions, changeAllergens, labelTags, LabelsChanged, markLabelsChecked, setDiets } from "./label-tags";
import { suggestLabel } from "./label-suggestions";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

test("suggestions, diets and allergens never touch the label check; only a person marking it does", async () => {
  const old = new Date("2026-01-05T12:00:00Z");
  const make = (id: string, name: string, category: string, data = {}) => prisma.item.create({ data: { id: `label-${id}`, name: `${name}`, unit: "each", unitCost: 1, category, ...data } });
  const milk = await make("milk", "Whole milk", "Dairy"), kale = await make("kale", "Kale", "Produce", { allergenReviewedAt: old }), rub = await make("rub", "House rub", "Spices", { allergens: "mustard" });
  const ids = [milk.id, kale.id, rub.id];
  const read = async () => new Map((await prisma.item.findMany({ where: { id: { in: ids } } })).map((item) => [item.id, item]));
  const checks = async () => { const items = await read(); return ids.map((id) => items.get(id)!.allergenReviewedAt?.toISOString() ?? null); };
  const before = [null, old.toISOString(), null];
  const suggestion = (item: typeof milk) => ({ ...labelTags(item), suggested: suggestLabel(item)! });
  try {
    await acceptSuggestions(prisma, [suggestion(milk), suggestion(kale)]);
    let items = await read();
    assert.deepEqual([items.get(milk.id)!.diet, items.get(milk.id)!.allergens, items.get(kale.id)!.diet, items.get(kale.id)!.allergens], ["vegetarian", "milk", "vegan", null]);
    assert.deepEqual(await checks(), before);

    // A suggestion that's no longer the one on screen saves nothing, for any row.
    await prisma.item.update({ where: { id: kale.id }, data: { diet: null } });
    await assert.rejects(acceptSuggestions(prisma, [suggestion(kale), suggestion(milk)]), LabelsChanged);
    assert.equal((await read()).get(kale.id)!.diet, null, "all or nothing");

    await setDiets(prisma, ids, "neither"); await setDiets(prisma, [kale.id], null);
    items = await read(); assert.deepEqual(ids.map((id) => items.get(id)!.diet), ["neither", null, "neither"]); assert.deepEqual(await checks(), before);
    await assert.rejects(setDiets(prisma, [milk.id, "label-gone"], "vegan"), LabelsChanged);
    assert.equal((await read()).get(milk.id)!.diet, "neither", "a missing ingredient stops the whole change");

    // Only the ticked and cleared boxes apply: a tag added meanwhile stays, and wheat brings gluten.
    await prisma.item.update({ where: { id: rub.id }, data: { allergens: "mustard,soy" } });
    await changeAllergens(prisma, rub.id, { add: ["wheat"], remove: ["mustard"] });
    assert.equal((await read()).get(rub.id)!.allergens, "wheat,soy,gluten"); assert.deepEqual(await checks(), before);
    await changeAllergens(prisma, rub.id, { add: [], remove: ["wheat", "soy", "gluten"] }); assert.equal((await read()).get(rub.id)!.allergens, null);

    // The check covers the tags the chef saw. If one moved, nobody in the group is marked.
    const seen = [...(await read()).values()].map(labelTags);
    await prisma.item.update({ where: { id: milk.id }, data: { allergens: "milk,soy" } });
    await assert.rejects(markLabelsChecked(prisma, seen), /Whole milk changed since this page loaded/);
    assert.deepEqual(await checks(), before);
    const now = new Date("2026-12-28T12:00:00Z"), two = [...(await read()).values()].filter((item) => item.id !== kale.id).map(labelTags);
    const others = await prisma.item.findMany({ where: { id: { notIn: ids } }, select: { id: true, allergenReviewedAt: true }, orderBy: { id: "asc" } });
    await markLabelsChecked(prisma, two, now);
    assert.deepEqual(await checks(), [now.toISOString(), old.toISOString(), now.toISOString()], "only the chosen rows");
    assert.deepEqual(await prisma.item.findMany({ where: { id: { notIn: ids } }, select: { id: true, allergenReviewedAt: true }, orderBy: { id: "asc" } }), others);
    items = await read(); assert.equal(items.get(milk.id)!.allergens, "milk,soy", "marking changes no tags");
  } finally { await prisma.item.deleteMany({ where: { id: { in: ids } } }); }
});
