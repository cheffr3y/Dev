import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Paste a new version over a recipe that's already here: see what changes, keep one line, save in place.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), items = [], recipes = [];
const item = async (name, unitCost, allergens = null) => { const row = await db.item.create({ data: { name: `${name} ${stamp}`, unit: "lb", unitCost, allergens, priceUpdatedAt: new Date(), category: "Dry Goods" } }); items.push(row.id); return row; };
const paste = (title, rows, extra = "") => `${title}\nA short description.\n\nField\tSpecification\nCategory\tStock/Broth\nStation\tKitchen\nYield Quantity\t4\nYield Unit\tgal\nPrep Time\t20 min\nCook Time\t5 hr 45 min\nShelf Life\t4 days refrigerated\nIngredients\nQty\tIngredient\tPrep\n${rows.map(row => row.join("\t")).join("\n")}\n${extra}`;
const method = "Method\nPreheat oven — Set combi to 400°F, 10 min.\nRoast bones — Roast until golden, 45 min.\n";
try {
  const bones = await item("Quenby Bones", 1), feet = await item("Quenby Feet", 2), butter = await item("Quenby Butter", 4, "milk"), thyme = await item("Quenby Thyme", 12), bay = await item("Quenby Bay", 20);
  const name = `Quenby Stock ${stamp}`;
  const recipe = await db.recipe.create({ data: { name, prodCode: `Q${String(stamp).slice(-7)}`, category: "Stocks", yieldQty: 512, yieldUnit: "fl oz", menuPrice: 1, holdLifeDays: 3, storage: "Label and date.", instructions: "Preheat oven to 400 — 5 min\nRoast bones — 30 min",
    items: { create: [[bones, 16, "lb"], [butter, 1, "lb"], [thyme, 0.5, "oz"], [bay, 2, "gram"]].map(([row, quantity, unit], sortOrder) => ({ itemId: row.id, quantity, unit, sortOrder, note: row === bones ? "Raw" : null })) } } }); recipes.push(recipe.id);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] }), page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("manager@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  const put = async text => { await page.evaluate(value => navigator.clipboard.writeText(value), text); await page.getByRole("textbox", { name: "Recipe text" }).click(); await page.keyboard.press("Control+v"); };
  await fs.mkdir("/tmp/recipe-update-review", { recursive: true });

  await page.goto(`${base}/recipes/${recipe.id}`); await page.getByRole("link", { name: "Paste an update" }).click(); await page.waitForURL(`${base}/recipes/import?update=${recipe.id}`);
  await page.getByRole("heading", { name: `Update ${name}` }).waitFor();
  await put(paste(`${name} (Better)`, [["20 lb", bones.name, ""], ["4 lb", feet.name, "Cleaned"], ["2 g", bay.name, ""]], method));
  const line = row => page.getByRole("group", { name: row.name, exact: true });
  await line(bones).getByText("Was 16 lb, Raw").waitFor(); await line(feet).getByText("New to this recipe").waitFor(); await line(bay).getByText("No change").waitFor();
  assert.equal(await line(bones).getByLabel(/^Prep note/).inputValue(), "Raw", "a note the paste leaves blank stays");
  assert.equal(await page.getByLabel(/^Name/).inputValue(), name);
  assert.deepEqual([await page.getByLabel("Yield qty").inputValue(), await page.getByLabel("Yield unit").inputValue()], ["512", "fl oz"]);
  assert.equal(await page.getByLabel("Storage & holding").inputValue(), "Label and date.");
  await page.getByText(/takes Milk off the recipe's allergens/).waitFor(); await page.getByText(/Printed labels still use 3 days/).waitFor();
  const missing = page.getByRole("region", { name: "Not in the paste" });
  assert.equal(await missing.getByText("Will be removed").count(), 2); await page.getByText("Saving removes 2 ingredients.").waitFor();
  await missing.getByRole("button", { name: `Keep ${thyme.name}` }).click(); await missing.getByText("Stays as it is").waitFor(); await page.getByText("Saving removes 1 ingredient.").waitFor();
  await page.screenshot({ path: "/tmp/recipe-update-review/review.png", fullPage: true });
  await page.getByRole("button", { name: "Update recipe" }).click(); await page.waitForURL(`${base}/recipes/${recipe.id}`);
  await page.getByText(feet.name).first().waitFor(); await page.screenshot({ path: "/tmp/recipe-update-review/saved.png", fullPage: true });
  const read = () => db.recipe.findUniqueOrThrow({ where: { id: recipe.id }, include: { items: { include: { item: true }, orderBy: { sortOrder: "asc" } } } });
  let saved = await read();
  assert.deepEqual(saved.items.map(row => [row.item.name, row.quantity, row.unit]), [[bones.name, 20, "lb"], [feet.name, 4, "lb"], [bay.name, 2, "gram"], [thyme.name, 0.5, "oz"]]);
  assert.deepEqual([saved.prodCode, saved.menuPrice, saved.category, saved.station, saved.cookMinutes, saved.version], [recipe.prodCode, 1, "Stock/Broth", "Kitchen", 345, 2]);
  assert.match(saved.instructions, /^Preheat oven — Set combi/);

  // The ordinary paste page finds the same name and offers the update; the paste and the confirmed match carry over.
  await page.goto(`${base}/recipes/import`);
  await put(paste(name, [["22 lb", `Meaty quenby bones ${stamp}`, ""]]));
  await page.getByRole("group", { name: `Meaty quenby bones ${stamp}` }).getByRole("button", { name: /^Yes/ }).click();
  await page.getByRole("button", { name: "Update that recipe instead" }).click(); await page.waitForURL(/update=/);
  await page.getByText("Was 20 lb, Raw").waitFor(); await page.getByText("The paste has no method, so the current one stays.").waitFor();
  await page.getByRole("button", { name: "Keep all 3" }).click();
  // Someone else saves first: this review is refused and nothing is lost.
  await db.recipe.update({ where: { id: recipe.id }, data: { station: "Prep" } });
  await page.getByRole("button", { name: "Update recipe" }).click(); await page.getByRole("alert").filter({ hasText: "changed after you opened this review" }).waitFor();
  assert.equal((await read()).items[0].quantity, 20);
  await page.getByRole("button", { name: "Start over" }).click(); await page.waitForLoadState("networkidle");
  await put(paste(name, [["22 lb", bones.name, ""]])); await page.getByText("Now: Prep").waitFor();
  await page.getByRole("button", { name: "Keep all 3" }).click(); await page.getByRole("button", { name: "Update recipe" }).click(); await page.waitForURL(`${base}/recipes/${recipe.id}`);
  saved = await read(); assert.equal(saved.items[0].quantity, 22); assert.equal(saved.items.length, 4); assert.match(saved.instructions, /^Preheat oven — Set combi/);
  assert.equal(await db.recipe.count({ where: { name } }), 1); assert.deepEqual(errors, []);

  await context.clearCookies(); await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill("staff@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  await page.goto(`${base}/recipes/${recipe.id}`); await page.getByRole("heading", { name }).waitFor(); assert.equal(await page.getByRole("link", { name: "Paste an update" }).count(), 0);
  await page.goto(`${base}/recipes/import?update=${recipe.id}`); await page.waitForURL(`${base}/`);
  console.log("Recipe update: changes shown, one line kept, saved in place, stale review refused, staff kept out.");
} finally {
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
