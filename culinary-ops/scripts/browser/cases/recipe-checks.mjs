import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Allergen suggestions, the main protein prompt, by-products (whey from ricotta) and the price tester.
// The app suggests and shows. Only a manager's click saves, and the slider never does. Names and prices are invented.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), recipes = [], items = [], errors = [];
const open = async (email) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", (error) => errors.push(error.message)); page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
const until = async (check, message) => { for (let i = 0; i < 75; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 200)); } assert.fail(message); };
const item = async (name, unitCost, data = {}) => { const row = await db.item.create({ data: { name: `${name} ${stamp}`, unit: "lb", unitCost, priceUpdatedAt: new Date(), category: "Dry goods", ...data } }); items.push(row.id); return row; };
const make = async (code, name, data) => { const row = await db.recipe.create({ data: { name: `${name} ${stamp}`, prodCode: `${code}${String(stamp).slice(-7)}`, category: "Entrée", yieldQty: 4, yieldUnit: "lb", instructions: "Rest 20 minutes", ...data } }); recipes.push(row.id); return row; };
let page;
try {
  const dairy = await item("Whole milk", 2, { allergens: "milk", allergenReviewedAt: new Date() }), egg = await item("Egg, Quail", 4), roll = await item("Bread, Baguette", 1), beans = await item("Navy beans", 3, { allergenReviewedAt: new Date() });
  const ricotta = await make("R", "Check ricotta", { category: "Cheese", items: { create: { itemId: dairy.id, quantity: 8, unit: "lb" } } });
  const braise = await make("B", "Check bean braise", { items: { create: { itemId: beans.id, quantity: 4, unit: "lb" } } });
  const plate = await make("P", "Check brisket plate", { menuPrice: 20, yieldQty: 2, yieldUnit: "each", items: { create: [{ itemId: egg.id, quantity: 1, unit: "lb" }, { itemId: roll.id, quantity: 1, unit: "lb" }] }, components: { create: { childId: braise.id, quantity: 2, unit: "lb" } } });
  page = await open("manager@local.test");
  const url = (row, edit) => `${base}/recipes/${row.id}${edit ? "?edit=1" : ""}`;
  const strip = page.getByRole("region", { name: "Allergen summary" }), panel = page.getByRole("complementary", { name: "Cost and details" });

  // By-product: ricotta keeps its cost, whey is free, and it brings ricotta's milk along.
  await page.goto(url(braise)); await strip.waitFor(); assert.match(await strip.innerText(), /No allergens tagged/); assert.match(await panel.innerText(), /\$12\.00/);
  await page.goto(url(ricotta, true)); const area = page.getByRole("region", { name: "By-products" });
  await area.getByText("Add something this recipe leaves behind").click(); const add = page.getByRole("form", { name: "Add by-product" });
  await add.getByLabel("By-product name").fill("Whey"); await add.getByLabel("Amount per batch").fill("6"); await add.getByLabel("By-product unit").fill("qt"); await add.getByLabel("Keeps for (days)").fill("5"); await add.getByRole("button", { name: "Add by-product" }).click();
  await area.getByText(/Whey, 6 qt per batch/).waitFor();
  await page.goto(url(braise, true)); await area.getByText("Use a by-product in this recipe").click(); const use = page.getByRole("form", { name: "Use a by-product" });
  const whey = await db.recipeByproduct.findFirstOrThrow({ where: { recipeId: ricotta.id } });
  await use.getByRole("combobox").selectOption(whey.id); await use.getByLabel("Amount").fill("3"); await use.getByLabel("By-product unit").fill("lb"); await use.getByRole("button", { name: "Use it here" }).click();
  await use.getByRole("alert").getByText(/measured in qt/).waitFor();
  assert.equal(await use.getByLabel("Amount").inputValue(), "3", "a refused save keeps what was typed"); await use.getByLabel("By-product unit").fill("qt"); await use.getByRole("button", { name: "Use it here" }).click();
  await area.getByText(/Uses 3 qt of Whey/).waitFor();
  await page.goto(url(braise)); await strip.getByText(/Contains milk/).waitFor(); assert.match(await page.locator("#recipe-ingredients").innerText(), /3 qt\s+Whey[\s\S]*Left over from Check ricotta[\s\S]*Free/); assert.match(await panel.innerText(), /\$12\.00/, "whey adds no cost");
  await page.goto(url(ricotta)); await panel.getByRole("heading", { name: "Save for other recipes" }).waitFor(); assert.match(await panel.innerText(), /\$16\.00[\s\S]*Whey[\s\S]*1.5 gal[\s\S]*Keeps 5 days[\s\S]*Check bean braise/);
  await page.goto(`${url(ricotta)}/print`); assert.match(await page.locator("body").innerText(), /Whey/); await page.goto(`${url(braise)}/print`); assert.match(await page.locator(".recipe-dossier").innerText(), /Whey[\s\S]*/); assert.match(await page.locator(".recipe-dossier").innerText(), /Milk/);
  // Ricotta can't use the braise that already uses its whey, and an ingredient's batch can't be deleted out from under it.
  await page.goto(url(ricotta, true)); await area.waitFor(); assert.equal(await area.getByText("Use a by-product in this recipe").count(), 0);

  // Suggestions reach the finished dish. Staff see them; a manager adds one tag or says why not.
  const staff = await open("staff@local.test"); await staff.goto(url(plate)); const staffStrip = staff.getByRole("region", { name: "Allergen summary" }); await staffStrip.getByText(/isn’t tagged for eggs/).waitFor(); assert.equal(await staffStrip.getByRole("button", { name: /tag to|has no/ }).count(), 0);
  await staff.getByText("No brisket found. Check the recipe.").waitFor(); assert.equal(await staff.getByText("Nothing is missing").count(), 0);
  await page.goto(url(plate)); await strip.getByRole("button", { name: `Add eggs tag to ${egg.name}` }).click(); await strip.getByText(/Contains milk, eggs/).waitFor();
  let row = await db.item.findUniqueOrThrow({ where: { id: egg.id } }); assert.equal(row.allergens, "eggs"); assert.equal(row.allergenReviewedAt, null, "tagging isn't checking the label"); assert.equal((await db.item.findUniqueOrThrow({ where: { id: roll.id } })).allergens, null, "one click, one ingredient");
  await strip.getByRole("button", { name: `${roll.name} has no wheat` }).click(); await strip.getByLabel(/How do you know/).fill("Made-up gluten-free roll"); await strip.getByRole("button", { name: "Save reason" }).click();
  await until(async () => await strip.getByText(/isn’t tagged for wheat/).count() === 0, "a dismissed suggestion stays gone"); await strip.getByText(/Not verified/).waitFor();
  assert.equal((await db.allergenDismissal.findFirstOrThrow({ where: { itemId: roll.id } })).reason, "Made-up gluten-free roll");

  // The protein prompt asks, keeps the cost on screen, and can be waved off.
  await page.getByText("No brisket found. Check the recipe.").waitFor(); assert.match(await panel.innerText(), /\$5\.50/); await page.getByText("Nothing is missing").click(); await page.getByRole("button", { name: "Stop asking" }).click(); await page.getByText("No brisket found. Check the recipe.").waitFor({ state: "detached" });

  // The price tester: beans up 100% inside the braise reaches the plate. Nothing is saved.
  await page.goto(url(braise)); const before = await db.item.findUniqueOrThrow({ where: { id: beans.id } });
  await page.locator("#recipe-ingredients").getByRole("button", { name: /^Navy beans/ }).click(); await panel.getByRole("slider").fill("100");
  assert.match(await panel.innerText(), /\$12\.00 to \$24\.00[\s\S]*Check brisket plate[\s\S]*\$5\.50 to \$8\.50[\s\S]*27\.5% to 42\.5%/); await page.screenshot({ path: "/tmp/recipe-checks.png" });
  await panel.getByRole("button", { name: "Reset" }).click(); assert.doesNotMatch(await panel.innerText(), /\$24\.00/); assert.deepEqual(await db.item.findUniqueOrThrow({ where: { id: beans.id } }), before);
  await panel.getByRole("region", { name: "Used in" }).getByRole("link", { name: /Check brisket plate/ }).waitFor();

  // Retiring a by-product in use keeps it, and its milk, where it's already used.
  await page.goto(url(ricotta, true)); await area.getByText(/Whey, 6 qt per batch/).click(); await area.getByRole("button", { name: "Remove Whey" }).click(); await until(async () => !(await db.recipeByproduct.findUniqueOrThrow({ where: { id: whey.id } })).active, "retired");
  await page.goto(url(braise)); await strip.getByText(/Contains milk/).waitFor();
  assert.deepEqual(errors, []);
  console.log("Recipe checks: free by-products that carry allergens, one-tag suggestions with reasons, the protein prompt, and a price tester that saves nothing.");
} catch (error) { if (page) { console.error("Stopped at", page.url()); await page.screenshot({ path: "/tmp/recipe-checks-failure.png", fullPage: true }).catch(() => {}); } throw error; }
finally {
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {}); await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
