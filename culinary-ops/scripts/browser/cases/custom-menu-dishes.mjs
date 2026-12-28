import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Dishes save as the chef leaves the row: quick edits, slow and lost connections, half-typed numbers,
// leaving the page, and one section order on the screen and in the packet.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), menus = [], recipes = [], items = [];
const open = async (email) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1100 } })).newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
try {
  const item = await db.item.create({ data: { name: `Dish base ${stamp}`, unit: "each", unitCost: 3, priceUpdatedAt: new Date(), allergenReviewedAt: new Date(), category: "Dry goods" } }); items.push(item.id);
  const recipe = await db.recipe.create({ data: { name: `Dish recipe ${stamp}`, prodCode: `D${String(stamp).slice(-7)}`, yieldQty: 1, yieldUnit: "each", items: { create: { itemId: item.id, quantity: 1, unit: "each" } } } }); recipes.push(recipe.id);
  const line = (menuTitle, section, sortOrder, data = {}) => ({ recipeId: recipe.id, menuTitle, section, sortOrder, portionQty: 1, portionUnit: "each", ...data });
  const menu = await db.customMenu.create({ data: { name: `Autosave ${stamp}`, style: "A_LA_CARTE", items: { create: [line("Torte", "Dessert", 0), line("Nuts", "Snacks", 1), line("Brisket", "Main", 2), line("Chicken", "Mains", 3)] } } }); menus.push(menu.id);
  const url = `${base}/custom-menus/${menu.id}`;
  const page = await open("admin@local.test");
  const saved = async (title, id = menu.id) => db.customMenuItem.findFirstOrThrow({ where: { customMenuId: id, menuTitle: title } });
  const row = (title) => page.getByRole("row").filter({ has: page.getByRole("button", { name: title, exact: true }) });
  // The panel holds the chosen dish's fields; its list row shows the same save status.
  const dish = page.getByRole("region", { name: "Selected dish" });
  const pick = async (title) => { await row(title).getByRole("button", { name: title, exact: true }).click(); await dish.getByRole("heading", { name: title, exact: true }).waitFor(); };
  const field = async (title, label) => { await pick(title); return dish.getByLabel(label, { exact: true }); };
  const price = (title) => field(title, "Menu price"), orders = (title) => field(title, "Expected orders"), portion = (title) => field(title, "Portion size");
  const says = (title, text) => row(title).getByText(text, { exact: true }).waitFor();
  const away = () => page.locator("h1").click();
  const screenOrder = () => page.locator("main button[aria-label^='Move '][aria-label$=' up']").evaluateAll((all) => all.map((b) => b.getAttribute("aria-label").slice(5, -3)));

  await page.goto(url); await page.waitForLoadState("networkidle"); await page.evaluate(() => { window.stayed = true; });
  assert.deepEqual(await screenOrder(), ["Mains", "Dessert", "Snacks"], "course order, then custom names; Main and Mains together");
  assert.equal(await page.getByRole("button", { name: /^Save( line)?$/ }).count(), 0, "no Save buttons on dishes");

  // Several dishes quickly, then reload.
  await (await price("Brisket")).fill("12.50"); await (await price("Chicken")).fill("11"); await (await orders("Chicken")).fill("30"); await (await price("Torte")).fill("8"); await (await price("Nuts")).fill("5");
  await away();
  for (const title of ["Brisket", "Chicken", "Torte", "Nuts"]) await says(title, "Saved");
  assert.equal(await page.evaluate(() => window.stayed), true, "choosing dishes while others save never reloads the page"); assert.match(page.url(), /\?dish=/);
  await page.reload();
  assert.deepEqual([await (await price("Brisket")).inputValue(), await (await price("Chicken")).inputValue(), await (await orders("Chicken")).inputValue(), await (await price("Torte")).inputValue(), await (await price("Nuts")).inputValue()], ["12.5", "11", "30", "8", "5"]);

  // A slow first reply: one save at a time, newest typing wins.
  const requests = []; let running = 0, most = 0, release;
  const held = new Promise((done) => { release = done; });
  await page.route("**/api/custom-menus/**", async (route) => { requests.push(route.request().postDataJSON()); running++; most = Math.max(most, running); if (requests.length === 1) await held; const response = await route.fetch(); running--; await route.fulfill({ response }); });
  await (await price("Brisket")).fill("13"); await away(); await says("Brisket", "Saving…");
  await (await price("Brisket")).fill("14"); await away(); await (await price("Brisket")).fill("15");
  assert.equal(requests.length, 1); release();
  for (let tries = 0; requests.length < 2; tries++) { assert.ok(tries < 50); await page.waitForTimeout(100); }
  await page.waitForTimeout(800); assert.equal(await (await price("Brisket")).inputValue(), "15", "replies and refreshes leave newer typing alone");
  await away(); await says("Brisket", "Saved");
  assert.deepEqual(requests, [{ menuPrice: "13" }, { menuPrice: "14" }, { menuPrice: "15" }]); assert.equal(most, 1);
  assert.equal((await saved("Brisket")).menuPrice, 15);
  await page.unroute("**/api/custom-menus/**");

  // Half-typed and missing numbers are never sent.
  let sent = 0; page.on("request", (request) => { if (request.url().includes("/api/custom-menus/")) sent++; });
  await (await price("Chicken")).click(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.type("1e"); await away();
  await says("Chicken", "Finish the number you started, or clear it.");
  await (await price("Chicken")).fill("11"); await (await portion("Chicken")).fill(""); await away();
  await says("Chicken", "Enter a portion size for one plate."); assert.equal(sent, 0); assert.equal((await saved("Chicken")).menuPrice, 11);
  await (await portion("Chicken")).fill("1"); await away();
  await row("Chicken").getByRole("alert").waitFor({ state: "detached" }); assert.equal(sent, 0, "back to the saved value: nothing to send");

  // A lost connection keeps the value and warns before leaving; Retry saves it.
  await page.route("**/api/custom-menus/**", (route) => route.abort());
  await (await price("Torte")).fill("9"); await away(); await says("Torte", "Couldn't reach the server. Your changes are still here.");
  let asked = 0; const refuse = (dialog) => { asked++; void dialog.dismiss(); }; page.on("dialog", refuse);
  await page.getByRole("link", { name: "Print packet with costing" }).click(); await page.waitForTimeout(400);
  assert.equal(asked, 1); assert.equal(page.url().split("?")[0], url); assert.equal(await (await price("Torte")).inputValue(), "9");
  await page.keyboard.press("ControlOrMeta+k"); await page.getByRole("combobox", { name: "Search actions, recipes & ingredients" }).fill("Vendors"); await page.getByRole("option", { name: /^Vendors/ }).first().click(); await page.waitForTimeout(400);
  assert.equal(asked, 2, "⌘K asks too"); assert.equal(page.url().split("?")[0], url);
  page.off("dialog", refuse); await page.unroute("**/api/custom-menus/**");
  await row("Torte").getByRole("button", { name: "Retry" }).click(); await says("Torte", "Saved"); assert.equal((await saved("Torte")).menuPrice, 9);

  // Someone else changes another part of the same dish: both edits survive.
  const torte = await saved("Torte"); await db.customMenuItem.update({ where: { id: torte.id }, data: { menuDescription: "With cherries" } });
  await (await price("Torte")).fill("9.5"); await away(); await says("Torte", "Saved");
  await dish.getByText("With cherries", { exact: true }).first().waitFor(); assert.equal((await saved("Torte")).menuDescription, "With cherries");

  // Trying a price moves the list and the totals, and saves only when asked.
  const plot = page.getByRole("group", { name: "Orders against margin a plate" });
  await (await orders("Brisket")).fill("20"); await away(); await says("Brisket", "Saved");
  const slider = page.getByRole("slider", { name: "Try a price for Brisket" });
  await slider.focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
  await page.getByText("+$40 for the event", { exact: true }).waitFor(); assert.match(await row("Brisket").innerText(), /\$17/); assert.equal((await saved("Brisket")).menuPrice, 15);
  // 20 × $17 + 30 × $11 against 50 plates at $3.
  assert.match(await page.locator("dl[aria-label='Key figures']").innerText(), /\$520[\s\S]*\$670[\s\S]*22\.4%/);
  await page.getByRole("button", { name: "Reset prices", exact: true }).last().click(); assert.match(await row("Brisket").innerText(), /\$15/);
  await slider.focus(); await page.keyboard.press("ArrowRight"); await page.getByRole("button", { name: "Save $16 price" }).click(); await says("Brisket", "Saved"); assert.equal((await saved("Brisket")).menuPrice, 16);
  await plot.getByRole("button", { name: /^Chicken, 30 orders, \$8\.00 margin a plate/ }).click(); await dish.getByRole("heading", { name: "Chicken", exact: true }).waitFor();

  // Move a section, then go straight to the packet from an edit: it waits for the save, without asking.
  await page.getByRole("button", { name: "Move Snacks up" }).click();
  for (let tries = 0; (await screenOrder())[1] !== "Snacks"; tries++) { assert.ok(tries < 50); await page.waitForTimeout(100); }
  assert.deepEqual(await screenOrder(), ["Mains", "Snacks", "Dessert"]);
  assert.equal(await page.getByRole("button", { name: "Move Mains up" }).isDisabled(), true); assert.equal(await page.getByRole("button", { name: "Move Dessert down" }).isDisabled(), true);
  await page.screenshot({ path: "/tmp/custom-menu-dishes.png", fullPage: true });
  await (await price("Nuts")).fill("6.25"); await page.getByRole("link", { name: "Print packet with costing" }).click();
  await page.waitForURL(`${url}/packet`); await page.getByRole("table", { name: "Dish costs" }).getByText("$6.25", { exact: true }).first().waitFor();
  assert.deepEqual(await page.locator("section").first().locator("h2").allTextContents(), ["Mains", "Snacks", "Dessert"], "the packet prints the screen's order");

  // Per guest: the edit form saves the same way, and a dish can change section.
  const buffet = await db.customMenu.create({ data: { name: `Buffet ${stamp}`, style: "PER_GUEST", guestCount: 20, items: { create: [line("Rolls", "Bread", 0), line("Ham", "Mains", 1)] } } }); menus.push(buffet.id);
  await page.goto(`${base}/custom-menus/${buffet.id}`);
  await pick("Rolls");
  await dish.locator("[name=portionQty]").fill("2"); await dish.locator("[name=section]").fill("Sides"); await away();
  await says("Rolls", "Saved"); await page.getByRole("button", { name: "Move Sides up" }).waitFor();
  const rolls = await saved("Rolls", buffet.id); assert.deepEqual([rolls.portionQty, rolls.section, rolls.portionUnit], [2, "Sides", "each"]);

  // A likely missing allergen is named here, listed before printing, and printed as not verified.
  const crab = await db.item.create({ data: { name: `Crab meat ${stamp}`, unit: "each", unitCost: 4, priceUpdatedAt: new Date(), category: "Seafood" } }); items.push(crab.id);
  const cake = await db.recipe.create({ data: { name: `Crab cake ${stamp}`, prodCode: `K${String(stamp).slice(-7)}`, yieldQty: 1, yieldUnit: "each", items: { create: { itemId: crab.id, quantity: 1, unit: "each" } } } }); recipes.push(cake.id);
  await db.customMenuItem.create({ data: { ...line("Harbor cake", "Snacks", 9), recipeId: cake.id, customMenuId: menu.id } });
  await page.goto(url); await page.getByText("One dish is likely missing allergens.", { exact: true }).waitFor(); await page.getByText(/needs a tag for shellfish\./).first().waitFor();
  await page.goto(`${url}/packet?copy=kitchen`);
  await page.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
  await page.getByRole("button", { name: "Print / Save as PDF" }).click();
  const ask = page.getByRole("dialog"); await ask.getByText("Harbor cake", { exact: true }).waitFor(); assert.equal(await page.evaluate(() => window.printed), 0, "problems come before printing");
  await ask.getByRole("button", { name: "Print anyway" }).click(); assert.equal(await page.evaluate(() => window.printed), 1);
  assert.equal(await page.locator("section").first().getByText("Allergens not verified", { exact: true }).count(), 1, "only that dish prints it");
  await page.goto(url); await page.getByRole("button", { name: "Fix tags" }).click();
  await page.getByRole("button", { name: `Add shellfish tag to Crab meat ${stamp}` }).click(); await page.getByText("One dish is likely missing allergens.", { exact: true }).waitFor({ state: "detached" });
  const tagged = await db.item.findUniqueOrThrow({ where: { id: crab.id } }); assert.equal(tagged.allergens, "shellfish"); assert.equal(tagged.allergenReviewedAt, null, "a tag is not a label check");

  // Staff can look, not change, and a request made by hand is refused.
  const staff = await open("staff@local.test"); await staff.goto(url);
  assert.equal(await staff.getByLabel("Menu price", { exact: true }).count(), 0); assert.equal(await staff.getByRole("button", { name: /^Move / }).count(), 0);
  const refused = await staff.evaluate(async (path) => (await fetch(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ menuPrice: "1" }) })).status, `/api/custom-menus/${menu.id}/dishes/${torte.id}`);
  assert.equal(refused, 403); assert.equal((await saved("Torte")).menuPrice, 9.5);
  console.log("Custom menu dishes: autosave in order, newest typing wins, bad numbers held back, Retry, leave warning, section order matches the packet.");
} finally {
  await db.customMenu.deleteMany({ where: { id: { in: menus } } }).catch(() => {});
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
