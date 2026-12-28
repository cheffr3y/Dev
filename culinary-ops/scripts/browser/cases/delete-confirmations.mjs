import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 1.4: no destructive action runs on a single click. Cancel keeps the record; OK deletes it.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const tag = `Confirm ${Date.now()}`;
const created = [];
try {
  const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@local.test" } });
  const venue = await db.venue.create({ data: { name: `${tag} Kitchen`, code: `CF${Date.now() % 100000}` } });
  created.push(() => db.venue.delete({ where: { id: venue.id } }));
  const date = new Date("2027-02-06T00:00:00Z");
  const records = {
    vendor: await db.vendor.create({ data: { name: `${tag} Vendor` } }),
    item: await db.item.create({ data: { name: `${tag} Ingredient`, unit: "lb", unitCost: 1 } }),
    event: await db.event.create({ data: { name: `${tag} Event`, venueId: venue.id, date } }),
    banquet: await db.banquet.create({ data: { name: `${tag} Banquet`, venueId: venue.id, date } }),
    festival: await db.festival.create({ data: { name: `${tag} Festival`, date } }),
    prep: await db.prepOrder.create({ data: { submittedByUserId: admin.id, destinationVenueId: venue.id, forDate: date } }),
    cook: await db.cook.create({ data: { name: `${tag} Cook`, venueId: venue.id } }),
  };
  // A recipe line is deleted on the spot too, so it asks like every other delete.
  const inUse = await db.item.create({ data: { name: `${tag} Flour`, unit: "lb", unitCost: 1 } }); created.push(() => db.item.delete({ where: { id: inUse.id } }));
  const child = await db.recipe.create({ data: { name: `${tag} Sauce`, prodCode: `CS${Date.now() % 1000000}`, category: "Sauce", yieldQty: 1, yieldUnit: "lb" } }); created.push(() => db.recipe.delete({ where: { id: child.id } }));
  const dish = await db.recipe.create({ data: { name: `${tag} Dish`, prodCode: `CD${Date.now() % 1000000}`, category: "Entrée", yieldQty: 1, yieldUnit: "each",
    items: { create: { itemId: inUse.id, quantity: 1, unit: "lb" } }, components: { create: { childId: child.id, quantity: 1, unit: "lb" } } }, include: { items: true, components: true } });
  created.push(() => db.recipe.delete({ where: { id: dish.id } }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addCookies([{ name: "activeVenue", value: venue.id, url: base }]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill("admin@local.test");
  await page.getByLabel("Password", { exact: true }).fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);

  let answer = false; const asked = [];
  page.on("dialog", dialog => { asked.push(dialog.message()); void (answer ? dialog.accept() : dialog.dismiss()); });
  const cases = [
    { name: "vendor", url: "/vendors", button: () => page.locator("form").filter({ has: page.locator(`input[value="${records.vendor.id}"]`) }).getByRole("button", { name: "delete", exact: true }), exists: () => db.vendor.findUnique({ where: { id: records.vendor.id } }) },
    { name: "ingredient", url: `/items?q=${encodeURIComponent(records.item.name)}`, button: () => page.locator("form").filter({ has: page.locator(`input[value="${records.item.id}"]`) }).getByRole("button", { name: "Delete", exact: true }).first(), exists: () => db.item.findUnique({ where: { id: records.item.id } }) },
    { name: "prep order", url: `/prep-orders/${records.prep.id}`, button: () => page.getByRole("button", { name: "Delete prep order", exact: true }), exists: () => db.prepOrder.findUnique({ where: { id: records.prep.id } }) },
    { name: "event", url: `/events/${records.event.id}`, button: () => page.getByRole("button", { name: "Delete event", exact: true }), exists: () => db.event.findUnique({ where: { id: records.event.id } }) },
    { name: "banquet", url: `/banquets/${records.banquet.id}`, button: () => page.getByRole("button", { name: "Delete banquet", exact: true }), exists: () => db.banquet.findUnique({ where: { id: records.banquet.id } }) },
    { name: "festival", url: `/festivals/${records.festival.id}`, button: () => page.getByRole("button", { name: "Delete festival", exact: true }), exists: () => db.festival.findUnique({ where: { id: records.festival.id } }) },
    { name: "cook", url: "/schedule/cooks", button: () => page.locator("form").filter({ has: page.locator(`input[name="id"][value="${records.cook.id}"]`) }).getByRole("button", { name: "Delete", exact: true }), exists: () => db.cook.findUnique({ where: { id: records.cook.id } }) },
    { name: "recipe ingredient", url: `/recipes/${dish.id}?edit=1`, button: () => page.getByRole("button", { name: `Remove ${inUse.name}`, exact: true }), exists: () => db.recipeItem.findUnique({ where: { id: dish.items[0].id } }) },
    { name: "sub-recipe", url: `/recipes/${dish.id}?edit=1`, button: () => page.getByRole("button", { name: `Remove ${child.name}`, exact: true }), exists: () => db.recipeComponent.findUnique({ where: { id: dish.components[0].id } }) },
  ];
  for (const item of cases) {
    await page.goto(base + item.url);
    answer = false;
    const before = asked.length;
    await item.button().click();
    await page.waitForTimeout(400);
    assert.equal(asked.length, before + 1, `${item.name}: delete must ask first`);
    assert.ok(await item.exists(), `${item.name}: Cancel keeps the record`);
    answer = true;
    await item.button().click();
    for (let i = 0; i < 40 && await item.exists(); i++) await page.waitForTimeout(250);
    assert.equal(await item.exists(), null, `${item.name}: OK deletes the record`);
  }
  console.log(`All ${cases.length} deletes ask first; Cancel keeps the record and OK deletes it.`);
} finally {
  for (const undo of created.reverse()) await undo().catch(() => {});
  await browser.close(); await db.$disconnect();
}
