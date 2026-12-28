import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Recipes open read-only for everyone. Managers edit on purpose, Save Changes follows real differences,
// and leaving with unsaved work asks first, the browser's Back button included.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), recipes = [], items = [], errors = [];
const open = async (email) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
const until = async (check, message) => { for (let i = 0; i < 75; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 200)); } assert.fail(message); };
try {
  const item = await db.item.create({ data: { name: `View cream ${stamp}`, unit: "each", unitCost: 2, priceUpdatedAt: new Date(), allergens: "milk", category: "Dairy" } }); items.push(item.id);
  const spare = await db.item.create({ data: { name: `View spare ${stamp}`, unit: "each", unitCost: 1, priceUpdatedAt: new Date(), allergenReviewedAt: new Date(), category: "Dry goods" } }); items.push(spare.id);
  const recipe = await db.recipe.create({ data: {
    name: `View soup ${stamp}`, prodCode: `V${String(stamp).slice(-7)}`, category: "Soup", station: "Hot Line", yieldQty: 1.25, yieldUnit: "qt", menuPrice: 8, prepMinutes: 10, allergens: "mustard",
    instructions: "Build Roux — whisk\nSeason\n— Migrated notes —\nEquipment: rondeau", storage: "Cool fast\r\nLabel", shelfLife: "3 days", holdLifeDays: 3, items: { create: { itemId: item.id, quantity: 2, unit: "each" } },
  } }); recipes.push(recipe.id);
  const url = `${base}/recipes/${recipe.id}`, edit = `${url}?edit=1`;
  const row = () => db.recipe.findUniqueOrThrow({ where: { id: recipe.id } });
  const before = await row();
  const page = await open("manager@local.test");
  const visibleInputs = (p) => p.locator(".recipe-editor-workspace :is(input:not([type=range]), select, textarea):visible").evaluateAll((all) => all.map((field) => field.getAttribute("aria-label")));
  const saveButton = page.getByRole("button", { name: "Save changes", exact: true });
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const status = page.locator(".recipe-command-header").getByRole("status");
  let answer = false, asked = []; page.on("dialog", (dialog) => { asked.push(dialog.type()); void (answer ? dialog.accept() : dialog.dismiss()); });

  // View: nothing to type in but the multiplier (the price slider only previews), and the label warning is on screen without scrolling.
  await page.goto(url);
  assert.deepEqual(await visibleInputs(page), ["Custom batch multiplier"]);
  assert.equal(await page.locator("#recipeForm").count(), 0); assert.equal(await saveButton.count(), 0);
  const strip = page.getByRole("region", { name: "Allergen summary" });
  assert.match(await strip.innerText(), /Contains milk, mustard[\s\S]*1 ingredient label not checked[\s\S]*3 days/i);
  const box = await strip.boundingBox(); assert.ok(box.y >= 0 && box.y + box.height < 900, `warning at ${box.y}`);
  assert.deepEqual(await page.locator("#recipe-method ol > li").allInnerTexts().then((all) => all.map((text) => text.replace(/\s+/g, " ").trim())), ["1 Build Roux. whisk", "2 Season"]);
  assert.match(await page.locator("#recipe-method").innerText(), /Kitchen notes[\s\S]*Equipment: rondeau/i);
  await page.getByRole("button", { name: "4 times standard batch", exact: true }).click();
  assert.match(await page.locator("#recipe-ingredients").innerText(), /8 each/);
  await page.screenshot({ path: "/tmp/recipe-view.png" });

  // Edit opens on purpose, keeps the tab and the multiplier, and has nothing to save yet.
  await tab("HACCP & Compliance").click(); await page.getByRole("link", { name: "Edit recipe" }).click(); await page.waitForURL(edit);
  await page.getByLabel("Shelf Life", { exact: true }).waitFor();
  assert.equal(await tab("HACCP & Compliance").getAttribute("aria-selected"), "true");
  assert.equal(await page.getByLabel("Custom batch multiplier").inputValue(), "4");
  await page.waitForTimeout(300);
  assert.equal(await saveButton.isDisabled(), true); assert.equal(await status.count(), 0, "opening Edit isn't a change");
  await tab("Formula & Method").click();
  await page.getByText("save on their own as you add, change or remove them").waitFor();
  await page.getByRole("button", { name: "2 times standard batch", exact: true }).click(); assert.equal(await saveButton.isDisabled(), true, "the multiplier is only a preview");

  // Every kind of change turns Save on; putting it back turns Save off.
  const change = async (name, make, undo) => {
    await make(); await until(async () => !(await saveButton.isDisabled()), `${name}: Save stays off`); await status.getByText("Unsaved changes", { exact: true }).waitFor();
    await undo(); await until(() => saveButton.isDisabled(), `${name}: Save stays on after undoing`);
  };
  await change("name", () => page.getByLabel("Name", { exact: true }).fill("Other"), () => page.getByLabel("Name", { exact: true }).fill(recipe.name));
  await change("price", () => page.getByLabel("Menu Price ($)").fill("9"), () => page.getByLabel("Menu Price ($)").fill("8.00"));
  await change("yield", () => page.getByLabel("Yield Qty").fill("2"), () => page.getByLabel("Yield Qty").fill("1.25"));
  await change("category", () => page.getByLabel("Category").selectOption({ index: 3 }), () => page.getByLabel("Category").selectOption("Soup"));
  await change("step order", () => page.getByRole("button", { name: "Move step 2 up" }).click(), () => page.getByRole("button", { name: "Move step 1 down" }).click());
  await change("step text", () => page.getByLabel("Step 2 details").fill("Season well"), () => page.getByLabel("Step 2 details").fill("Season"));
  await change("half-typed number", async () => { await page.getByLabel("Cook (min)").click(); await page.keyboard.type("1e"); }, async () => { await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace"); });
  await tab("HACCP & Compliance").click();
  const soy = page.locator('input[name="allergen"][value="soy"]');
  await change("allergen", () => soy.check(), () => soy.uncheck());
  await change("storage", () => page.getByLabel(/^Storage Instructions/).fill("Cool"), () => page.getByLabel(/^Storage Instructions/).fill("Cool fast\nLabel"));
  await tab("Formula & Method").click();
  await page.getByRole("button", { name: "+ Add Step" }).click(); await page.waitForTimeout(200); assert.equal(await saveButton.isDisabled(), true, "a blank step is nothing to save");
  assert.deepEqual(await row(), before, "previews and undone edits never touch the recipe");

  // Leaving with unsaved work asks: links, ⌘K, Back, Done editing and closing the tab.
  await page.getByLabel("Name", { exact: true }).fill(`View bisque ${stamp}`);
  const stays = async (name, leave) => { asked = []; answer = false; await leave(); await until(() => asked.length > 0, `${name}: never asked`); await page.waitForTimeout(300); assert.deepEqual(asked, ["confirm"], name); assert.equal(page.url(), edit, name); assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), `View bisque ${stamp}`, name); };
  await stays("link", () => page.getByRole("link", { name: "All recipes" }).click());
  await stays("Done editing", () => page.getByRole("link", { name: "Done editing" }).click());
  await stays("Back", () => page.evaluate(() => history.back()));
  await stays("Back again", () => page.evaluate(() => history.back()));
  await stays("⌘K", async () => { await page.keyboard.press("ControlOrMeta+k"); await page.getByRole("combobox", { name: "Search actions, recipes & ingredients" }).fill("Vendors"); await page.getByRole("option", { name: /^Vendors/ }).first().click(); });
  asked = []; await page.close({ runBeforeUnload: true }); await until(() => asked.length > 0, "closing never asked"); assert.deepEqual(asked, ["beforeunload"]); assert.equal(page.isClosed(), false);
  // The side panel opens over the form and Back closes it; neither asks.
  asked = []; await page.getByRole("link", { name: item.name, exact: true }).click(); await page.getByRole("dialog").waitFor(); await page.evaluate(() => history.back()); await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.deepEqual(asked, []); assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), `View bisque ${stamp}`);
  // OK drops the edits: View and a fresh Edit both show the saved recipe.
  await page.getByLabel("Menu Price ($)").fill("99"); answer = true; await page.evaluate(() => history.back()); await page.waitForURL(url);
  await page.getByRole("link", { name: "Edit recipe" }).waitFor(); assert.match(await page.locator(".recipe-kpis").innerText(), /\$8\.00/); assert.equal(await page.locator("#recipeForm").count(), 0);
  await page.getByRole("link", { name: "Edit recipe" }).click(); await page.getByLabel("Name", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), recipe.name); assert.equal(await page.getByLabel("Menu Price ($)").inputValue(), "8"); assert.deepEqual(await row(), before);

  // Rows save on their own, and don't disturb what's typed. A row left half-added counts as unsaved.
  await page.getByLabel("Station").fill("Pass");
  const quick = page.getByRole("form", { name: "Add recipe ingredients" });
  await quick.getByRole("combobox", { name: "Add ingredient" }).fill(spare.name); await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Enter");
  await page.locator("#recipe-ingredients").getByRole("link", { name: spare.name, exact: true }).waitFor();
  assert.equal(await page.getByLabel("Station").inputValue(), "Pass"); assert.equal(await saveButton.isDisabled(), false); assert.equal((await row()).station, "Hot Line");

  // Save changes only what was typed; every other field, on every tab, stays as it was.
  await saveButton.click(); await status.getByText("Changes saved", { exact: true }).waitFor(); assert.equal(await saveButton.isDisabled(), true);
  const after = await row(); const facts = ({ name, category, yieldQty, yieldUnit, menuPrice, prepMinutes, cookMinutes, instructions, allergens, shelfLife, holdLifeDays, criticalNotes, dietOverride }) => ({ name, category, yieldQty, yieldUnit, menuPrice, prepMinutes, cookMinutes, instructions, allergens, shelfLife, holdLifeDays, criticalNotes, dietOverride });
  assert.equal(after.station, "Pass"); assert.deepEqual(facts(after), facts(before)); assert.equal(after.storage.replace(/\r/g, ""), "Cool fast\nLabel");
  asked = [];
  await quick.getByRole("combobox", { name: "Add ingredient" }).fill("View"); await page.waitForTimeout(200); await quick.getByRole("combobox", { name: "Add ingredient" }).fill("");
  const edited = page.locator(`#formula-item-${item.id}`); await edited.getByText("Edit", { exact: true }).click(); await edited.getByLabel("Quantity").fill("3");
  answer = false; await page.getByRole("link", { name: "Done editing" }).click(); await until(() => asked.length > 0, "a half-edited row never asked"); assert.equal(page.url(), edit);
  await edited.getByRole("button", { name: "Save ingredient line" }).click(); await edited.getByText("Ingredient line saved.").waitFor(); await until(async () => /3 each|6 each/.test(await edited.innerText()), "row not refreshed");
  asked = []; await page.getByRole("link", { name: "Done editing" }).click(); await page.waitForURL(url); await page.getByRole("link", { name: "Edit recipe" }).waitFor();
  assert.deepEqual(asked, [], "nothing unsaved, nothing asked"); assert.match(await page.locator(".recipe-command-header").innerText(), /Pass/, "View shows what was just saved");

  // New recipes open in Edit.
  await page.goto(`${base}/recipes?new=1`); const create = page.locator("form").filter({ has: page.locator('[name="yieldUnit"]') }).first(); await create.waitFor();
  await create.locator('[name="name"]').fill(`View new ${stamp}`); await create.locator('button[type="submit"]').click(); await page.waitForURL(/\/recipes\/[^/]+\?edit=1$/);
  recipes.push(new URL(page.url()).pathname.split("/").pop()); await page.getByLabel("Yield Qty").waitFor();

  // Staff can't open Edit, even with the address.
  const staff = await open("staff@local.test"); await staff.goto(edit); await staff.getByRole("region", { name: "Allergen summary" }).waitFor();
  assert.deepEqual(await visibleInputs(staff), ["Custom batch multiplier"]); assert.equal(await staff.getByRole("link", { name: "Edit recipe" }).count(), 0); assert.equal(await staff.locator("#recipeForm").count(), 0);
  await staff.setViewportSize({ width: 390, height: 844 }); assert.ok(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Recipe view and edit: read-only by default, Save follows real changes, leaving asks (Back included), rows save alone, staff can't edit.");
} finally {
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
