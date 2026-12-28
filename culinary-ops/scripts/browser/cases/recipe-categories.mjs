import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Recipes list: a searchable category filter, one layout, 75 rows at a time and repeated names told apart.
// Cleanup merges old categories only after naming the recipes, and saves accept only approved ones.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = String(Date.now()), tag = `Cat${stamp.slice(-6)}`, ids = [], errors = [], odd = `Sides / ${tag}`, unclear = `gar ${tag}`;
const open = async (email, viewport = { width: 1440, height: 900 }) => {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
const until = async (check, message) => { for (let i = 0; i < 75; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 200)); } assert.fail(message); };
const make = async (code, name, category, data = {}) => { const row = await db.recipe.create({ data: { name, category, prodCode: `${tag}${code}`, yieldQty: 1, yieldUnit: "each", ...data } }); ids.push(row.id); return row; };
const approved = ["Starter", "Side", "Salad", "Soup", "Dessert", "Sauce", "Garnish", "Beverage", "Protein Fab", "Prep/Build"];
const get = (row) => db.recipe.findUniqueOrThrow({ where: { id: row.id }, include: { changes: { orderBy: { createdAt: "asc" } } } });
try {
  const old = new Date("2026-02-03T18:00:00Z");
  await db.recipe.createMany({ data: Array.from({ length: 80 }, (_, i) => ({ name: `${tag} filler ${String(i).padStart(2, "0")}`, category: approved[i % approved.length], prodCode: `${tag}F${i}`, yieldQty: 1, yieldUnit: "each" })) });
  ids.push(...(await db.recipe.findMany({ where: { name: { startsWith: `${tag} filler` } }, select: { id: true } })).map((row) => row.id));
  const slaw = await make("S1", `${tag} slaw`, odd, { station: "Garde Manger", version: 2, updatedAt: old }), twin = await make("S2", `${tag}  Slaw`, odd), micro = await make("G1", `${tag} micro mix`, unclear), burger = await make("B1", `${tag} zz burger`, "Entrée", { menuPrice: 16 });
  await db.recipeChange.create({ data: { recipeId: slaw.id, version: 2, summary: "Edited details", userName: "Someone else", createdAt: old } });

  const page = await open("manager@local.test"), rows = page.getByRole("region", { name: "Recipe costs" }).getByRole("row"), status = page.getByRole("status").filter({ hasText: "recipes" });
  const filter = page.getByRole("combobox", { name: "Filter by category", exact: true });
  const header = async () => (await rows.first().innerText()).toLowerCase();

  // 75 rows at first. Search and sorting still reach every recipe, and Show more survives a reload.
  await page.goto(`${base}/recipes?q=${tag}&sort=name`);
  await status.getByText(/^84 of \d+ recipes · showing the first 75$/).waitFor(); assert.equal(await rows.count(), 76, "75 rows and the header");
  assert.equal(await page.getByRole("link", { name: burger.name, exact: true }).count(), 0, "the last name isn't drawn yet");
  assert.match(await header(), /menu[\s\S]*food %/, "a match further down has a menu price");
  await page.getByLabel("Filter recipes").fill(burger.name); await status.getByText(/^1 of \d+ recipes$/).waitFor(); await page.getByRole("link", { name: burger.name, exact: true }).waitFor();
  await page.getByLabel("Filter recipes").fill(tag); await status.getByText(/showing the first 75/).waitFor();
  await page.getByRole("button", { name: "Show 9 more", exact: true }).click(); await status.getByText(/^84 of \d+ recipes$/).waitFor(); assert.equal(await rows.count(), 85);
  await page.reload(); await page.getByRole("link", { name: burger.name, exact: true }).waitFor(); assert.equal(await rows.count(), 85);
  assert.equal(await page.locator(`a[href="/recipes/${burger.id}"]`).count(), 1, "each recipe is drawn once");

  // The category filter searches as you type. Unfinished typing changes nothing.
  assert.equal(await filter.inputValue(), "All categories"); await filter.click(); const options = page.getByRole("listbox").getByRole("option");
  assert.equal(await options.count(), (await db.recipe.groupBy({ by: ["category"] })).length + 1, "opening lists every category"); await filter.fill(tag); await until(async () => await options.count() === 2, "typing narrows the categories");
  await page.getByLabel("Filter recipes").click(); await until(async () => await filter.inputValue() === "All categories", "leaving puts the choice back"); assert.equal(new URL(page.url()).searchParams.get("category"), null);
  await filter.click(); await filter.fill(tag); await options.filter({ hasText: odd }).click(); await page.waitForURL((url) => url.searchParams.get("category") === odd);
  await status.getByText(/^2 of \d+ recipes$/).waitFor(); assert.doesNotMatch(await header(), /menu|food %/, "no menu columns when nothing shown has a menu price");

  // Two recipes with one name show station, code and date.
  assert.match(await rows.filter({ hasText: slaw.prodCode }).innerText(), new RegExp(`Garde Manger · ${slaw.prodCode} · updated Feb 3, 2026`));
  assert.match(await rows.filter({ hasText: twin.prodCode }).innerText(), new RegExp(`No station · ${twin.prodCode} · updated `));
  await page.screenshot({ path: "/tmp/recipe-categories.png" });
  await filter.press("ArrowUp"); await filter.fill("all cat"); await filter.press("Enter"); await page.waitForURL((url) => !url.searchParams.has("category")); assert.equal(await filter.inputValue(), "All categories");
  await page.goto(`${base}/recipes?category=${encodeURIComponent(unclear)}`); await status.getByText(/^1 of \d+ recipes$/).waitFor(); assert.equal(await filter.inputValue(), unclear);
  await page.goto(`${base}/recipes?category=Nowhere`); await page.getByText("No recipes match your filters.").waitFor(); await page.getByRole("button", { name: "Reset filters", exact: true }).click(); await until(async () => await rows.count() > 1, "reset brings the list back");

  // An old category still saves. A made-up one can't be created.
  await page.goto(`${base}/recipes/${twin.id}?edit=1`); await page.getByLabel("Station", { exact: true }).first().fill("Grill"); await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await until(async () => (await get(twin)).station === "Grill", "a recipe in an old category saves"); assert.equal((await get(twin)).category, odd);
  await page.goto(`${base}/recipes?new=1`); const create = page.locator("form").filter({ has: page.locator('[name="yieldUnit"]') }).first();
  await create.locator('[name="name"]').fill(`${tag} made up`); await create.locator('[name="category"]').evaluate((select) => { select.add(new Option("Invented", "Invented")); select.value = "Invented"; });
  const refused = page.waitForResponse((response) => response.request().method() === "POST"); await create.getByRole("button", { name: /^Create/ }).click(); assert.equal((await refused).status(), 500);
  assert.equal(await db.recipe.count({ where: { name: `${tag} made up` } }), 0); errors.length = 0; // the refusal is reported as a page error

  // Cleanup: suggested where the spelling fits, the chef's call where it doesn't, and it asks with the names.
  const stale = await open("admin@local.test"); await stale.goto(`${base}/recipes/${twin.id}?edit=1`); await stale.getByLabel("Station", { exact: true }).first().waitFor();
  await page.goto(`${base}/cleanup#recipe-categories`); const card = page.locator("#recipe-categories"), dialog = page.getByRole("dialog");
  const target = (name) => card.getByRole("combobox", { name: `Move “${name}” to`, exact: true }), move = (name) => card.locator("li").filter({ hasText: name }).getByRole("button");
  assert.equal(await target(odd).inputValue(), "Side"); assert.equal(await target(unclear).inputValue(), ""); assert.equal(await move(unclear).isDisabled(), true);
  await move(odd).click(); await dialog.getByRole("heading", { name: `Move 2 recipes from “${odd}” into “Side”?`, exact: true }).waitFor(); assert.match(await dialog.innerText(), new RegExp(`${tag} slaw`, "i"));
  await page.screenshot({ path: "/tmp/recipe-categories-merge.png" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await dialog.waitFor({ state: "detached" }); assert.equal((await get(slaw)).category, odd, "Cancel moves nothing");
  const late = await make("S3", `${tag} late side`, odd);
  await move(odd).click(); await dialog.getByRole("button", { name: "Move 2 recipes", exact: true }).click();
  await card.getByRole("alert").getByText(/Nothing was moved: .* had 2 recipes when this page loaded and has 3 now/).waitFor(); assert.equal((await get(slaw)).category, odd);
  await move(odd).filter({ hasText: "Move 3…" }).click(); await dialog.getByRole("button", { name: "Move 3 recipes", exact: true }).click();
  await card.getByText(`Moved 3 recipes from “${odd}” into “Side”.`, { exact: true }).waitFor(); await target(odd).waitFor({ state: "detached" });
  for (const row of [slaw, twin, late]) assert.equal((await get(row)).category, "Side");
  let moved = await get(slaw); assert.equal(moved.version, 2); assert.equal(moved.updatedAt.toISOString(), old.toISOString()); assert.equal(moved.changes.at(-1).detail, `Category: ${odd} → Side`);
  await target(unclear).selectOption("Garnish"); await move(unclear).click(); await dialog.getByRole("button", { name: "Move 1 recipe", exact: true }).click(); await until(async () => (await get(micro)).category === "Garnish", "a chosen category moves");

  // A page left open since the merge can't bring the old category back, and its other edits still save.
  await stale.getByLabel("Station", { exact: true }).first().fill("Pantry"); await stale.getByRole("button", { name: "Save Changes", exact: true }).click();
  await until(async () => (await get(twin)).station === "Pantry", "the open page saves"); assert.equal((await get(twin)).category, "Side");
  // The merge isn't an editing session: the next real edit still gets a new version.
  await page.goto(`${base}/recipes/${slaw.id}?edit=1`); await page.getByLabel("Station", { exact: true }).first().fill("Grill"); await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await until(async () => (await get(slaw)).version === 3, "the next edit is version 3");

  await make("S4", `${tag} staff side`, odd); const staff = await open("staff@local.test"); await staff.goto(`${base}/cleanup`);
  await staff.locator("#recipe-categories").getByText(`“${odd}”`, { exact: true }).waitFor(); assert.equal(await staff.locator("#recipe-categories :is(select, button)").count(), 0);

  const phone = await open("admin@local.test", { width: 390, height: 844 }); await phone.goto(`${base}/recipes?q=${encodeURIComponent(burger.name)}`);
  const cardRow = phone.getByRole("row").filter({ hasText: burger.name }); assert.match(await cardRow.innerText(), /Batch cost[\s\S]*Cost \/ yield unit[\s\S]*Menu price[\s\S]*\$16\.00[\s\S]*Food cost/);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "no sideways scroll on a phone");
  await phone.goto(`${base}/recipes?q=${tag}`); await phone.getByRole("row").nth(74).waitFor();
  assert.ok(await phone.getByRole("region", { name: "Recipe costs" }).evaluate((list) => list.scrollHeight <= list.clientHeight + 1), "a phone scrolls the page, not a box inside it");
  await phone.screenshot({ path: "/tmp/recipe-categories-phone.png" });
  assert.deepEqual(errors, []);
  console.log("Recipe categories: searchable filter, one layout of 75 rows, repeated names, approved-only saves, and merges that ask first and keep versions passed.");
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) { console.error("Stopped at", page.url()); await page.screenshot({ path: "/tmp/recipe-categories-failure.png" }).catch(() => {}); }
  throw error;
} finally {
  await db.recipe.deleteMany({ where: { id: { in: ids } } }); await browser.close(); await db.$disconnect();
}
