import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 3.1: an empty recipe (the audit's "Cheese Curds") reads Incomplete, never $0.00 or "Current prices".
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const name = `Empty curds ${Date.now()}`;
let id, vegan, hummus, rollout, custom;
try {
  id = (await db.recipe.create({ data: { name, prodCode: `Z${String(Date.now()).slice(-6)}`, yieldQty: 4, yieldUnit: "each", menuPrice: 9 } })).id;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  await page.goto(`${base}/recipes?q=${encodeURIComponent(name)}`);
  const row = page.getByRole("row").filter({ hasText: name });
  await row.getByText(/Incomplete$/).waitFor(); await row.getByText("No ingredients", { exact: false }).first().waitFor();
  const text = await row.innerText();
  assert.doesNotMatch(text, /\$0\.00/, "No zero cost for an empty recipe");
  assert.doesNotMatch(text, /Current prices/, "No green badge for an empty recipe");
  assert.doesNotMatch(text, /%/, "No food-cost % on an estimate");
  await page.goto(`${base}/recipes?q=${encodeURIComponent(name)}&preview=recipe:${id}`);
  const quick = await page.request.get(`${base}/api/workspace?kind=recipe&id=${id}`);
  const body = await quick.json();
  assert.equal(body.costComplete, false); assert.deepEqual(body.costBlockers, ["No ingredients yet"]);
  console.log("An empty recipe reads Incomplete in the list and quick-view; no $0.00, green badge or %.");

  // Roadmap 3.1: printed costing says "estimate" and prints no food-cost % for an incomplete dish.
  await page.goto(`${base}/recipes/${id}/print?costs=1`);
  const costing = page.getByRole("region", { name: "Recipe Costing" });
  await costing.getByText("Batch cost estimate", { exact: true }).waitFor();
  await costing.getByText("— until fully costed", { exact: true }).waitFor();
  await costing.getByText(/^Incomplete: no ingredients yet\./).waitFor();

  const stamp = Date.now();
  vegan = await db.item.create({ data: { name: `Packet chickpeas ${stamp}`, unit: "lb", unitCost: 2, priceUpdatedAt: new Date(), allergenReviewedAt: new Date(), diet: "vegan", category: "Dry goods" } });
  hummus = await db.recipe.create({ data: { name: `Packet hummus ${stamp}`, prodCode: `H${String(stamp).slice(-6)}`, yieldQty: 4, yieldUnit: "each", menuPrice: 8, prepMinutes: 15, items: { create: { itemId: vegan.id, quantity: 1, unit: "lb" } } } });
  rollout = await db.menuRollout.create({ data: { name: `Packet rollout ${stamp}`, items: { create: [{ recipeId: id, sortOrder: 1 }, { recipeId: hummus.id, sortOrder: 2 }] } } });
  await page.goto(`${base}/menus/${rollout.id}/packet`);
  const dossier = page.locator("#costing");
  await dossier.getByText("Average food cost · 1 of 2 dishes validated", { exact: true }).waitFor();
  await dossier.getByText("Opening food cost estimate", { exact: true }).waitFor();
  const emptyRow = dossier.getByRole("row").filter({ hasText: name });
  await emptyRow.getByText("Incomplete: no ingredients yet", { exact: true }).waitFor();
  await emptyRow.getByText("Estimate", { exact: true }).waitFor();
  assert.doesNotMatch(await emptyRow.innerText(), /%/, "No FC % on a printed estimate");
  assert.match(await dossier.getByRole("row").filter({ hasText: hummus.name }).innerText(), /%/, "A fully costed dish keeps its FC %");

  custom = await db.customMenu.create({ data: { name: `Packet custom ${stamp}`, guestCount: 10, pricePerGuest: 20, items: { create: [
    { recipeId: id, portionQty: 1, portionUnit: "each", sortOrder: 1 }, { recipeId: hummus.id, portionQty: 1, portionUnit: "each", sortOrder: 2 },
  ] } } });
  await page.goto(`${base}/custom-menus/${custom.id}/packet`);
  await page.getByRole("region", { name: "Print controls", exact: true }).getByRole("button", { name: "1-Page Squeeze", exact: true }).waitFor(); // roadmap 5.7
  await page.getByText("Food cost estimate", { exact: true }).waitFor();
  await page.getByText("1 of 2 dishes fully costed", { exact: true }).waitFor();
  await page.getByText("Shown once every dish is fully costed", { exact: true }).waitFor();
  await page.getByRole("table", { name: "Dish costs" }).getByText("Total (estimate)", { exact: true }).waitFor();
  // Roadmap 5.6 chef's copy: make-ahead list (longest first, missing times flagged last), station index, order list by vendor.
  const makeAhead = page.getByRole("table", { name: "Make-ahead list" });
  const aheadRows = makeAhead.locator("tbody tr");
  assert.match(await aheadRows.nth(0).innerText(), new RegExp(`${hummus.name}[\\s\\S]*15 min`), "the timed recipe leads");
  assert.match(await aheadRows.nth(1).innerText(), new RegExp(`${name}[\\s\\S]*No time set`), "a recipe with no time is flagged last");
  await page.getByLabel("Station index").getByText("No station set", { exact: true }).waitFor();
  const order = page.getByRole("table", { name: "Order from no vendor set" });
  assert.match(await order.getByRole("row").filter({ hasText: vegan.name }).innerText(), /No pack size set/);
  await fs.mkdir("/tmp/cost-completeness-review", { recursive: true });
  await page.screenshot({ path: "/tmp/cost-completeness-review/custom-packet.png", fullPage: true });
  // Roadmap 3.3 (D6): vegan / vegetarian marks only from recorded tags, with a warning before printing.
  const warning = page.getByRole("status", { name: "Before you print" });
  await warning.getByText(new RegExp(`^Vegan / vegetarian not recorded for ${name}\\.`)).waitFor();
  assert.equal(await warning.getByText(hummus.name).count(), 0);
  await page.goto(`${base}/custom-menus/${custom.id}/packet?copy=kitchen`);
  const menuSheet = page.locator("section[aria-labelledby='custom-packet-title']");
  await menuSheet.getByText("Vegan ·", { exact: true }).waitFor();
  assert.equal(await menuSheet.getByText("Vegan ·", { exact: true }).count(), 1, "the untagged dish prints no diet mark");
  assert.equal(await page.getByText("Food cost estimate", { exact: true }).count(), 0, "the client copy has no costs");
  assert.equal(await page.getByRole("heading", { name: "Order list by vendor" }).count(), 0, "the client copy has no order list");
  await page.getByRole("table", { name: "Make-ahead list" }).waitFor();
  await page.getByRole("status", { name: "Before you print" }).waitFor();
  console.log("Printed recipe, menu and custom menu packets mark estimates and hold back FC %; client menu marks vegan only from tags and warns before printing.");
} finally {
  if (custom) await db.customMenu.delete({ where: { id: custom.id } }).catch(() => {});
  if (rollout) await db.menuRollout.delete({ where: { id: rollout.id } }).catch(() => {});
  if (hummus) await db.recipe.delete({ where: { id: hummus.id } }).catch(() => {});
  if (vegan) await db.item.delete({ where: { id: vegan.id } }).catch(() => {});
  if (id) await db.recipe.delete({ where: { id } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
