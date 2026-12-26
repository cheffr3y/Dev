import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// A ticketed dinner built through the forms: included dishes, one entree of several, one of two
// desserts and a prepaid extra; the ticket is priced on the costliest picks.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), items = [], recipes = [];
let menuId;
const make = async (name, cost) => {
  const item = await db.item.create({ data: { name: `${name} base ${stamp}`, unit: "each", unitCost: cost, priceUpdatedAt: new Date(), allergenReviewedAt: new Date(), category: "Dry goods" } });
  items.push(item.id);
  const recipe = await db.recipe.create({ data: { name: `${name} ${stamp}`, prodCode: `T${items.length}${String(stamp).slice(-6)}`, yieldQty: 1, yieldUnit: "each", items: { create: { itemId: item.id, quantity: 1, unit: "each" } } } });
  recipes.push(recipe.id);
  return recipe.name;
};
try {
  const dishes = [
    [await make("Relish tray", 2), "Relish", "Included"], [await make("Chicken", 5), "Entrees", "Guest picks one", 12], [await make("Filet", 14), "Entrees", "Guest picks one", 8],
    [await make("Torte", 2), "Desserts", "Guest picks one", 10], [await make("Sorbet", 1), "Desserts", "Guest picks one", 10], [await make("Oysters", 6), "Extras", "Prepaid extra", 4, 24],
  ];
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);

  await page.goto(`${base}/custom-menus`);
  const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create custom menu →" }) });
  if (!await create.isVisible()) await page.getByText("+ New custom menu", { exact: true }).click();
  await create.getByRole("radio", { name: /^Ticketed dinner/ }).check();
  await create.getByLabel("Menu name").fill(`Supper club ${stamp}`);
  await create.getByLabel("Guests", { exact: true }).fill("20");
  await create.getByRole("button", { name: "Create custom menu →" }).click();
  await page.waitForURL(/\/custom-menus\/(?!.*packet)[a-z0-9]+$/);
  menuId = page.url().split("/").pop();

  for (const [index, [name, section, role, count, price]] of dishes.entries()) {
    const form = page.locator("#new-custom-line");
    await form.getByPlaceholder("Search recipes & sub-recipes…").fill(name);
    await page.getByRole("option", { name: new RegExp(name) }).first().click();
    await form.getByRole("radio", { name: new RegExp(`^${role}`) }).check();
    await form.locator("[name=portionQty]").fill("1");
    await form.locator("[name=section]").fill(section);
    if (count) await form.locator("[name=expectedOrders]").fill(String(count));
    if (price) await form.locator("[name=menuPrice]").fill(String(price));
    if (role === "Guest picks one") assert.equal(await form.locator("input[name=menuPrice]").count(), 0, "a choice has no price of its own");
    await form.getByRole("button", { name: "Add to menu" }).click();
    for (let tries = 0; await db.customMenuItem.count({ where: { customMenuId: menuId } }) !== index + 1; tries++) { assert.ok(tries < 75, `${name} saved`); await page.waitForTimeout(200); }
    await page.locator("table").getByText(name, { exact: true }).first().waitFor();
  }

  // Costliest ticket: 2 + 14 + 2 = $18; at 30% food cost that is $60.
  const stat = (label) => page.locator("main").getByText(label, { exact: true }).locator("..");
  assert.match(await stat("Charge at least").innerText(), /\$60\b/);
  assert.match(await stat("Food cost per ticket").innerText(), /\$18\.00[\s\S]*Cheapest picks: \$8\.00/);
  const chicken = page.getByRole("table", { name: "Entrees choices" }).getByRole("row").filter({ hasText: dishes[1][0] });
  assert.match(await chicken.innerText(), /\$9\.00[\s\S]*\$30\.00/, "chicken with the costliest dessert");
  assert.match(await page.getByRole("table", { name: "Prepaid extras" }).innerText(), /\$24\.00[\s\S]*25/);

  await page.getByText("Menu details, guests & ticket price", { exact: true }).click();
  await page.getByLabel("Ticket price ($, optional)").fill("65");
  await page.getByRole("button", { name: "Save menu details" }).click();
  // Mix: 2 + (12×5 + 8×14)/20 + 1.5 = $12.10 of $65.
  await page.getByText("$12.10 average per ticket at the picks entered", { exact: true }).waitFor();
  await page.getByText(/^27\.7% food cost at most$/).waitFor(); // the saved price: $18 of $65
  assert.match(await stat("Expected food cost %").innerText(), /18\.6%/);
  await fs.mkdir("/tmp/ticketed-dinner-review", { recursive: true });
  await page.goto(`${base}/custom-menus/${menuId}`);
  await page.screenshot({ path: "/tmp/ticketed-dinner-review/menu.png", fullPage: true });

  await page.getByText("Edit dish", { exact: true }).nth(2).click(); // filet: 8 → 7 picks through the edit form
  const edit = page.locator("form[id^='custom-line-']").nth(2);
  await edit.locator("[name=expectedOrders]").fill("7"); await edit.getByRole("button", { name: "Save line" }).click();
  await page.getByText("19 picks entered for 20 guests.", { exact: true }).waitFor();

  await page.goto(`${base}/custom-menus/${menuId}/packet`);
  await page.getByRole("heading", { name: "Ticket costing" }).waitFor();
  await page.screenshot({ path: "/tmp/ticketed-dinner-review/packet.png", fullPage: true });
  await page.goto(`${base}/custom-menus/${menuId}/packet?copy=kitchen`);
  await page.getByRole("heading", { name: "Entrees · choose one" }).waitFor();
  await page.getByRole("heading", { name: "Prepaid extras", exact: true }).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /\$\d/, "no dollar amounts on the client copy");
  await page.goto(`${base}/custom-menus`);
  await page.getByText(/charge at least \$60 · priced \$65\.00/).waitFor();
  console.log("Ticketed dinner: built through the forms, priced on the costliest picks, mix from picks, client copy has no dollars.");
} finally {
  if (menuId) await db.customMenu.delete({ where: { id: menuId } }).catch(() => {});
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
