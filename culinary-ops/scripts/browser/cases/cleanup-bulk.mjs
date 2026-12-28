import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Cleanup in bulk: diets, allergens and suggestions save tags only. Only "Mark checked", after naming
// every ingredient, records a label check. Ticks and scroll stay put after each save.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), ids = [], errors = [], category = `Dairy ${stamp}`;
const open = async (email, viewport = { width: 1440, height: 900 }) => {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
const until = async (check, message) => { for (let i = 0; i < 75; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 200)); } assert.fail(message); };
try {
  const old = new Date("2025-01-05T12:00:00Z");
  const names = ["Whole milk", "Heavy cream", "Sharp cheddar", "Oat milk", ...Array.from({ length: 8 }, (_, i) => `Bulk filler ${"abcdefgh"[i]} ${stamp}`)];
  for (const [i, name] of names.entries()) {
    const item = await db.item.create({ data: { name, unit: "each", unitCost: 1, priceUpdatedAt: new Date(), category, allergens: i === 4 ? "soy" : null, allergenReviewedAt: i === 1 ? old : null } });
    ids.push(item.id);
  }
  const [milk, cream, cheddar, oat, filler] = ids;
  const read = async () => new Map((await db.item.findMany({ where: { id: { in: ids } } })).map((item) => [item.id, item]));
  const untouched = async (when) => { const items = await read(); assert.deepEqual(ids.map((id) => items.get(id).allergenReviewedAt?.getTime() ?? null), ids.map((id) => id === cream ? old.getTime() : null), `label checks after ${when}`); };

  const page = await open("manager@local.test");
  await page.goto(`${base}/cleanup?all=1`);
  const row = (id) => page.locator(`[data-row="${id}"]`), bar = page.getByRole("region", { name: "Bulk actions" }), dialog = page.getByRole("dialog");
  const tick = (name) => page.getByRole("checkbox", { name: `Select ${name}`, exact: true });
  await page.getByLabel("Category", { exact: true }).selectOption(category);
  assert.equal(await page.locator("[data-row]").count(), ids.length, "the category filter narrows the list");

  // Suggestions are only words on the row until someone takes them.
  assert.match(await row(milk).innerText(), /Suggested: Vegetarian \+ Milk/); assert.match(await row(cheddar).innerText(), /Suggested: Milk/);
  assert.doesNotMatch(await row(cheddar).innerText(), /Suggested: Veg/); assert.doesNotMatch(await row(oat).innerText(), /Suggested/);
  assert.ok([...(await read()).values()].every((item) => item.diet === null), "looking at suggestions saves nothing");
  await page.getByRole("button", { name: "Use suggestion for Sharp cheddar", exact: true }).click();
  await until(async () => (await read()).get(cheddar).allergens === "milk", "one suggestion saves"); await untouched("one suggestion");
  await row(cheddar).getByText("Allergens: Milk", { exact: true }).waitFor(); assert.doesNotMatch(await row(cheddar).innerText(), /Suggested/);

  assert.equal(await bar.getByRole("button", { name: "Set diet" }).count(), 0, "no bulk actions until something is ticked");
  await tick("Whole milk").check(); await tick("Heavy cream").check(); await tick("Oat milk").check();
  await bar.getByText("3 selected", { exact: true }).waitFor();
  await bar.getByRole("button", { name: "Use suggestions (2)", exact: true }).click();
  await until(async () => (await read()).get(cream).diet === "vegetarian", "suggestions save");
  let items = await read(); assert.deepEqual([milk, cream, oat].map((id) => [items.get(id).diet, items.get(id).allergens]), [["vegetarian", "milk"], ["vegetarian", "milk"], [null, null]]);
  await untouched("bulk suggestions");
  await bar.getByText(/Filled in suggestions on 2 ingredients/).waitFor(); await bar.getByText("3 selected", { exact: true }).waitFor();

  // Setting a diet over ones already there names them first. Cancel changes nothing.
  await bar.getByLabel("Diet for selected ingredients").selectOption("vegan");
  await bar.getByRole("button", { name: "Set diet", exact: true }).click();
  assert.match(await dialog.innerText(), /Change the diet on 2 ingredients[\s\S]*Heavy cream[\s\S]*Vegetarian → Vegan/); assert.doesNotMatch(await dialog.innerText(), /Oat milk/);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await dialog.waitFor({ state: "detached" });
  assert.equal((await read()).get(milk).diet, "vegetarian"); assert.equal((await read()).get(oat).diet, null);
  await tick("Whole milk").uncheck(); await tick("Heavy cream").uncheck();
  await bar.getByRole("button", { name: "Set diet", exact: true }).click();
  await until(async () => (await read()).get(oat).diet === "vegan", "a bulk diet saves"); await untouched("a bulk diet");
  assert.equal((await read()).get(milk).diet, "vegetarian", "only ticked rows change");
  await page.getByLabel("Diet for Sharp cheddar", { exact: true }).selectOption("neither");
  await until(async () => (await read()).get(cheddar).diet === "neither", "a row's diet saves"); await untouched("a row's diet");

  // Allergens open on the row. Scroll and ticks survive the save.
  await tick("Heavy cream").check();
  await page.getByRole("button", { name: `Edit allergens for ${names[4]}`, exact: true }).click();
  const editor = page.getByRole("form", { name: `Allergens for ${names[4]}` });
  assert.equal(await editor.getByRole("checkbox", { name: "Soy" }).isChecked(), true);
  assert.equal(await editor.getByRole("button", { name: "Save allergens" }).isDisabled(), true, "nothing to save yet");
  await editor.getByRole("checkbox", { name: "Wheat" }).check(); await editor.getByRole("checkbox", { name: "Soy" }).uncheck();

  // Unsaved allergen ticks can't be marked checked, and leaving asks first.
  await tick(names[4]).check(); await bar.getByRole("button", { name: "Mark checked…", exact: true }).click();
  await bar.getByRole("alert").getByText(/Save or cancel the allergen changes on Bulk filler/).waitFor(); assert.equal(await dialog.count(), 0);
  await tick(names[4]).uncheck();
  const asked = []; page.once("dialog", (box) => { asked.push(box.message()); void box.dismiss(); });
  await row(filler).getByRole("link").click(); await until(() => asked.length === 1, "leaving asks"); assert.match(asked[0], /Allergen changes haven't been saved/); assert.match(page.url(), /\/cleanup/);

  const spot = await page.evaluate(() => scrollY); assert.ok(spot > 0);
  await db.item.update({ where: { id: filler }, data: { allergens: "soy,eggs" } }); // someone else adds a tag meanwhile
  await editor.getByRole("button", { name: "Save allergens", exact: true }).click(); await editor.waitFor({ state: "detached" });
  assert.equal((await read()).get(filler).allergens, "eggs,wheat,gluten", "only the changed boxes apply"); await untouched("allergens");
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - spot) < 400, "the list stays where it was");
  assert.equal(await tick("Heavy cream").isChecked(), true); assert.equal(await tick("Oat milk").isChecked(), true);

  // Mark checked names each ingredient with its tags, and stops if a tag moved since.
  await bar.getByRole("button", { name: "Mark checked…", exact: true }).click();
  await dialog.getByRole("heading", { name: "You've checked the labels for these 2 ingredients?", exact: true }).waitFor();
  assert.match(await dialog.innerText(), /Heavy cream[\s\S]*Milk · Vegetarian[\s\S]*Oat milk[\s\S]*No allergens tagged · Vegan/);
  await page.screenshot({ path: "/tmp/cleanup-bulk.png" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await dialog.waitFor({ state: "detached" }); await untouched("cancelling");
  await db.item.update({ where: { id: oat }, data: { allergens: "tree_nuts" } });
  await bar.getByRole("button", { name: "Mark checked…", exact: true }).click(); await dialog.getByRole("button", { name: "Yes, mark 2 checked", exact: true }).click();
  await bar.getByRole("alert").getByText(/Nothing was saved: Oat milk changed since this page loaded/).waitFor(); await untouched("a tag that moved");
  await row(oat).getByText("Allergens: Tree Nuts", { exact: true }).waitFor(); assert.equal(await tick("Oat milk").isChecked(), true, "the current tags show and the ticks stay");
  await bar.getByRole("button", { name: "Mark checked…", exact: true }).click(); await dialog.getByRole("button", { name: "Yes, mark 2 checked", exact: true }).click();
  await bar.getByText("Marked 2 ingredients checked.", { exact: true }).waitFor(); await row(cream).waitFor({ state: "detached" });
  items = await read(); const checked = ids.filter((id) => items.get(id).allergenReviewedAt > new Date(stamp)); assert.deepEqual(checked, [cream, oat], "only the ticked rows");
  assert.equal(items.get(oat).allergens, "tree_nuts"); assert.equal(items.get(oat).diet, "vegan");

  // A suggestion nobody took is named before the row can leave the list.
  await page.getByRole("button", { name: "Label checked for Whole milk", exact: true }).click(); assert.doesNotMatch(await dialog.innerText(), /Suggested/);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Edit allergens for Whole milk", exact: true }).click(); const milkForm = page.getByRole("form", { name: "Allergens for Whole milk" });
  await milkForm.getByRole("checkbox", { name: "Milk" }).uncheck(); await milkForm.getByRole("button", { name: "Save allergens", exact: true }).click(); await milkForm.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Label checked for Whole milk", exact: true }).click();
  assert.match(await dialog.innerText(), /No allergens tagged · Vegetarian[\s\S]*Suggested but not tagged: Milk/);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await dialog.waitFor({ state: "detached" });

  // Select all covers the rows on screen, never ones the filter hides.
  await page.getByRole("checkbox", { name: /^Select all \d+ shown$/ }).check(); await bar.getByText(`${ids.length - 2} selected`, { exact: true }).waitFor();
  await bar.getByRole("button", { name: "Clear selection", exact: true }).click(); assert.equal(await tick("Whole milk").isChecked(), false);

  // Losing the connection says so, keeps the old value and offers Retry.
  await page.route("**/cleanup*", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
  await page.getByLabel("Diet for Whole milk", { exact: true }).selectOption("neither");
  await row(milk).getByRole("alert").waitFor(); assert.equal(await page.getByLabel("Diet for Whole milk", { exact: true }).inputValue(), "vegetarian");
  await page.unroute("**/cleanup*"); await row(milk).getByRole("button", { name: "Retry", exact: true }).click();
  await until(async () => (await read()).get(milk).diet === "neither", "Retry saves"); assert.equal((await read()).get(milk).allergenReviewedAt, null);

  // Staff read the list and get no controls. A demoted manager's open page can't save either.
  const staff = await open("staff@local.test"); await staff.goto(`${base}/cleanup?all=1`);
  await staff.getByRole("link", { name: "Whole milk", exact: true }).first().waitFor();
  assert.equal(await staff.locator("#allergens :is(input, select, button)").count(), 0);
  const manager = await db.user.findUniqueOrThrow({ where: { email: "manager@local.test" } });
  await db.user.update({ where: { id: manager.id }, data: { role: "STAFF" } });
  try { await page.getByLabel("Diet for Whole milk", { exact: true }).selectOption("vegan"); await new Promise((done) => setTimeout(done, 1500)); assert.equal((await read()).get(milk).diet, "neither"); }
  finally { await db.user.update({ where: { id: manager.id }, data: { role: manager.role } }); }

  const phone = await open("admin@local.test", { width: 390, height: 844 }); await phone.goto(`${base}/cleanup?all=1`);
  await phone.getByLabel("Category", { exact: true }).selectOption(category); await phone.getByRole("checkbox", { name: "Select Whole milk", exact: true }).check();
  await phone.getByRole("button", { name: `Edit allergens for ${names[4]}`, exact: true }).click();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "no sideways scroll on a phone");
  const actions = await phone.getByRole("region", { name: "Bulk actions" }).boundingBox(); assert.ok(actions.y >= 0 && actions.y + actions.height <= 844, "bulk actions stay on screen");
  await phone.screenshot({ path: "/tmp/cleanup-bulk-phone.png" });
  assert.deepEqual(errors, []);
  console.log("Bulk Cleanup: suggestions, diets and allergens leave label checks alone; Mark checked names each ingredient and applies only to ticked rows.");
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) { console.error("Stopped at", page.url()); await page.screenshot({ path: "/tmp/cleanup-bulk-failure.png" }).catch(() => {}); }
  throw error;
} finally {
  await db.item.deleteMany({ where: { id: { in: ids } } }); await browser.close(); await db.$disconnect();
}
