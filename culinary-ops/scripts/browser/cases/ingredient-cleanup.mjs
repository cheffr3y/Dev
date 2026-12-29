import { launchBrowser, browserBaseUrl } from "../harness.mjs";
// Uses only the disposable fixtures served by scripts/test-prep-postgres.sh.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";

const base = browserBaseUrl();
const browser = await launchBrowser();
const contexts = [];
const db = new PrismaClient();
async function login(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  contexts.push(context);
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(10000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(`${role}@local.test`); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
}
async function save(page, form, name) {
  const response = page.waitForResponse(response => response.request().method() === "POST");
  await form.getByRole("button", { name, exact: true }).click(); await response;
}
async function screenshot(page, name) {
  if (process.env.INGREDIENT_REVIEW_DIR) { await mkdir(process.env.INGREDIENT_REVIEW_DIR, { recursive: true }); await page.screenshot({ path: join(process.env.INGREDIENT_REVIEW_DIR, name), fullPage: true }); }
}
try {
  const page = await login("manager");
  await page.goto(`${base}/items?q=roma&flag=duplicates`);
  const sourceItem = await db.item.findFirstOrThrow({where:{recipeItems:{some:{recipe:{prodCode:"CLP"}}}}});
  const targetItem = await db.item.findFirstOrThrow({where:{gcode:"ROMA-KEEP",recipeItems:{some:{recipe:{prodCode:"CLS"}}}}});
  const sourcePath = `/items/${sourceItem.id}`, targetPath = `/items/${targetItem.id}`;
  await page.locator(`a[href="${targetPath}"]`).filter({hasText:"Edit / usage"}).waitFor();
  const source = sourcePath.split("/").at(-1), target = targetPath.split("/").at(-1);
  await page.goto(base + targetPath);
  const ingredient = page.locator("#ingredientForm");
  await ingredient.getByLabel("Pack quantity", { exact: true }).fill("160");
  await ingredient.getByLabel("Pack unit", { exact: true }).fill("oz");
  await save(page, ingredient, "Save"); await page.reload();
  assert.equal(await ingredient.getByLabel("Pack quantity", { exact: true }).inputValue(), "160");
  assert.equal(await page.getByLabel("Edible yield", { exact: true }).count(), 1); // yield is asked for once
  await page.getByRole("link", { name: "Cleanup test salad", exact: true }).waitFor();
  await screenshot(page, "ingredient-editor.png");
  await page.goto(`${base}/recipes`);
  await page.getByRole("button", { name: /^Cleanup test soup/ }).click(); await page.getByRole("heading", { name: "Cleanup test soup", exact: true }).waitFor();
  const soupPath = await page.getByRole("link", { name: "Open recipe", exact: true }).getAttribute("href");
  await page.goto(base + soupPath);
  // The soup's single raw-ingredient line (the duplicate merged below) is edited through its row's "Edit" disclosure.
  await page.getByRole("link", { name: "Edit recipe", exact: true }).click();
  const formulaRow = page.locator('tr[id^="formula-item-"]').filter({ has: page.locator("td.recipe-row-actions") }).first();
  await formulaRow.locator("td.recipe-row-actions summary").click();
  const line = formulaRow.locator("form").filter({ has: page.getByRole("button", { name: "Save ingredient line", exact: true }) });
  await line.getByLabel("Quantity", { exact: true }).fill("3");
  await line.locator('textarea[name="note"]').fill("finely diced");
  await save(page, line, "Save ingredient line");
  await page.getByRole("status").filter({ hasText: "Ingredient line saved." }).waitFor();
  await page.reload();
  await page.getByText("finely diced", { exact: true }).filter({ visible: true }).first().waitFor(); // the closed editor holds a hidden copy
  console.log("Full ingredient editor persists structured pack data; recipe lines edit quantities and notes directly.");
  await page.goto(`${base}/items/merge?source=${source}&target=${target}`);
  await page.getByRole("heading", { name: "Compare and replace", exact: true }).waitFor();
  await page.getByRole("cell").filter({ hasText: /^24 oz/ }).waitFor();
  await screenshot(page, "duplicate-comparison.png");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Apply reviewed replacement", exact: true }).click();
  await page.waitForURL(`${base}/cleanup?merged=1#duplicates`);
  await page.getByRole("status").filter({ hasText: "Ingredient replacement completed" }).waitFor();
  await page.getByRole("heading", { name: "Compare any two ingredients" }).waitFor(); // merge tools live on the one Cleanup page
  await page.goto(base + soupPath);
  await page.getByRole("row").filter({ hasText: "Tomato, Roma" }).filter({ hasText: "finely diced" }).waitFor();
  await page.getByText("finely diced", { exact: true }).filter({ visible: true }).first().waitFor(); // the closed editor holds a hidden copy
  const soupRow = page.getByRole("row").filter({ hasText: "Tomato, Roma" }).filter({ hasText: "finely diced" });
  assert.match(await soupRow.innerText(), /3 oz/);
  await page.goto(`${base}/items?q=roma`);
  assert.equal(await page.locator(`a[href="${sourcePath}"]`).count(), 0);
  assert.equal(await page.locator(`a[href="${targetPath}"]`).filter({hasText:/^2$/}).count(), 1);
  await screenshot(page, "ingredient-list.png");
  console.log("Reviewed consolidation replaces two recipes, converts/sums matching quantities, retains prep notes and removes only the confirmed duplicate.");
  // The old address forwards to the one Cleanup page; staff can read it but get no merge tools.
  const staff = await login("staff"); await staff.goto(`${base}/items/cleanup`); await staff.waitForURL(`${base}/cleanup#duplicates`);
  assert.equal(await staff.getByRole("heading", { name: "Compare any two ingredients" }).count(), 0);
  assert.equal(await staff.getByRole("link", { name: /^Keep .+$/ }).count(), 0);
  await staff.goto(base + targetPath); assert.equal(await staff.locator("#ingredientForm").count(), 0);
  console.log("Cleanup writes and full ingredient editing remain manager-only; staff can inspect usage.");

  // Roadmap 3.6: old Inventory / Order Guide rows — admin only, download first, then clear.
  const saved = { inventory: await db.inventoryItem.findMany(), guides: await db.orderGuide.findMany(), lines: await db.orderGuideLine.findMany() };
  const oldVenue = await db.venue.findFirstOrThrow();
  const oldItem = await db.item.create({ data: { name: "Old Records Browser Flour", unit: "lb", unitCost: 1, category: "Dry goods" } });
  await db.inventoryItem.create({ data: { venueId: oldVenue.id, itemId: oldItem.id, quantity: 3, par: 1, unit: "lb" } });
  try {
    for (const viewer of [staff, page]) { await viewer.goto(`${base}/cleanup`); assert.equal(await viewer.locator("#old-records").count(), 0, "only admins see old records"); }
    const admin = await login("admin"); await admin.goto(`${base}/cleanup#old-records`);
    const card = admin.locator("#old-records");
    await card.getByRole("heading", { name: /^Old Inventory and Order Guide records \(\d+\)$/ }).waitFor();
    const clear = card.getByRole("button", { name: /^2\. Clear \d+ old records$/ });
    assert.equal(await clear.isDisabled(), true, "Clear waits for the download");
    const download = admin.waitForEvent("download");
    await card.getByRole("link", { name: "1. Download CSV" }).click();
    const csv = await (await download).createReadStream().then(async (stream) => { let text = ""; for await (const chunk of stream) text += chunk; return text; });
    assert.match(csv, /"Inventory","[^"]+","","","Old Records Browser Flour","3","1","lb"/);
    assert.equal(await clear.isDisabled(), false);
    admin.once("dialog", (dialog) => dialog.accept());
    await clear.click();
    await admin.waitForURL(/oldRecords=cleared/);
    await card.getByText(/^Cleared \d+ old records\./).waitFor();
    assert.equal(await db.inventoryItem.count({ where: { itemId: oldItem.id } }), 0);
    assert.ok(await db.item.findUnique({ where: { id: oldItem.id } }), "the ingredient itself stays");
    const outsider = await browser.newContext(); const response = await outsider.request.get(`${base}/cleanup/old-records`, { maxRedirects: 0 });
    assert.notEqual(response.status(), 200, "signed-out download is refused"); await outsider.close();
    console.log("Old Inventory/Order Guide records: admin-only, CSV download unlocks Clear, clearing frees the ingredient.");
  } finally {
    await db.orderGuideLine.deleteMany({}); await db.orderGuide.deleteMany({}); await db.inventoryItem.deleteMany({});
    await db.item.deleteMany({ where: { id: oldItem.id } });
    await db.inventoryItem.createMany({ data: saved.inventory }); await db.orderGuide.createMany({ data: saved.guides }); await db.orderGuideLine.createMany({ data: saved.lines });
  }
} catch (error) {
  for (const context of contexts) for (const page of context.pages()) { console.error("Cleanup browser check stopped at", page.url()); await screenshot(page, "cleanup-failure.png"); }
  throw error;
} finally { for (const context of contexts) await context.close(); await browser.close(); await db.$disconnect(); }
