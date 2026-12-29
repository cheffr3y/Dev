import { launchBrowser, browserBaseUrl } from "../harness.mjs";
// Run against PREP_BROWSER_SMOKE=1 scripts/test-prep-postgres.sh only.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";


const base = browserBaseUrl();
const output = process.env.RECIPE_REVIEW_DIR || "/tmp/recipe-costing-review";
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
page.setDefaultTimeout(10000);
await mkdir(output, { recursive: true });

async function openRecipe(name) {
  await page.goto(`${base}/recipes`);
  // Picking a recipe fills the panel; its "Open recipe" link goes to the full page.
  await page.getByRole("region", { name: "Recipe costs" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
  const href = await page.getByRole("link", { name: "Open recipe", exact: true }).getAttribute("href");
  assert.ok(href);
  await page.goto(`${new URL(href, base).href}?edit=1`);
  await page.getByRole("heading", { name, exact: true }).waitFor();
  return page.url();
}

async function setYield(qty, unit) {
  const form = page.locator(".recipe-editor-workspace");
  await form.locator('[name="yieldQty"]').fill(String(qty));
  await form.locator('[name="yieldUnit"]').fill(unit);
  const response = page.waitForResponse((response) => response.request().method() === "POST");
  await form.getByRole("button", { name: "Save changes", exact: true }).click();
  await response;
  await page.reload();
}

try {
  await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill("manager@local.test");
  await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);

  const soup = await openRecipe("Cleanup test soup");
  await setYield(5, "lb");
  await page.getByText("Cost per oz", { exact: true }).waitFor();
  await page.screenshot({ path: join(output, "recipe-detail-desktop.png"), caret: "initial" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(output, "recipe-detail-phone.png"), caret: "initial" });
  const item = page.getByRole("region", { name: "Recipe formula" }).getByRole("link", { name: "Roma Tomato", exact: true });
  await item.click();
  const inspector = page.getByRole("dialog");
  await inspector.getByRole("heading", { name: "Roma Tomato", exact: true }).waitFor();
  // The whole ingredient is editable here, and closing never drops typing silently.
  const pack = inspector.getByLabel("Pack size", { exact: true }), saveItem = inspector.getByRole("button", { name: "Save ingredient", exact: true });
  await inspector.getByLabel("Reviewed usable yield", { exact: true }).waitFor();
  assert.ok(await inspector.evaluate(element => element.scrollWidth <= element.clientWidth));
  assert.equal(await saveItem.isDisabled(), true);
  await pack.fill("25 lb case");
  await inspector.getByRole("button", { name: "Close inspector", exact: true }).click();
  await inspector.getByRole("alert").filter({ hasText: "Some edits have not saved" }).waitFor();
  await saveItem.click();
  await inspector.getByText("Ingredient saved.", { exact: true }).waitFor();
  assert.equal(await pack.inputValue(), "25 lb case");
  await page.screenshot({ path: join(output, "ingredient-panel-phone.png") });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({ path: join(output, "ingredient-panel-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await inspector.waitFor();
  assert.equal(await pack.inputValue(), "25 lb case");
  await inspector.getByRole("button", { name: "Close inspector", exact: true }).click();
  await inspector.waitFor({ state: "detached" });
  await item.click();
  await pack.waitFor();
  await inspector.getByRole("button", { name: "Close inspector", exact: true }).click();
  await inspector.waitFor({ state: "detached" });
  assert.equal(page.url(), soup);
  assert.ok(await item.evaluate(element => element === document.activeElement));
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.mouse.move(700, 1000); // off the top bar, whose menus open under the pointer
  await page.getByRole("link", { name: "Print Recipe Card", exact: true }).click();
  assert.equal(await page.getByRole("heading", { name: "Recipe Costing", exact: true }).count(), 0);
  assert.ok(!(await page.locator(".recipe-dossier").innerText()).includes("$"));
  await page.getByRole("navigation", { name: "Recipe print content" }).getByRole("link", { name: "With costing", exact: true }).click();
  const costs = page.locator(".recipe-costing");
  await costs.getByText("Cost / lb", { exact: true }).waitFor();
  assert.match(await costs.innerText(), /\$0\.25/);
  assert.match(await costs.innerText(), /\$0\.05/);
  await page.getByRole("button", { name: "4 times standard batch", exact: true }).click();
  assert.equal(new URL(page.url()).searchParams.get("costs"), "1");
  await page.locator(".recipe-specs").getByText("20 lb", { exact: true }).waitFor();
  assert.match(await costs.innerText(), /\$1\.00/);
  assert.match(await costs.innerText(), /\$0\.05/);
  const ingredient = costs.getByRole("row").filter({ hasText: "Roma Tomato" });
  assert.match(await ingredient.innerText(), /8 oz/);
  await page.locator(".recipe-dossier").screenshot({ path: join(output, "batch-costing.png") });
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.getByRole("button", { name: "Print recipe with costing", exact: true }).isVisible(), false);
  assert.equal(await costs.isVisible(), true);
  await page.pdf({ path: join(output, "batch-costing.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("navigation", { name: "Recipe print content" }).getByRole("link", { name: "Kitchen copy", exact: true }).click();
  assert.equal(new URL(page.url()).searchParams.get("scale"), "4");
  await costs.waitFor({ state: "detached" });
  assert.equal(await costs.count(), 0);
  console.log("Kitchen/costing toggle and 4x batch quantities, totals, fixed rates, and print visibility passed.");

  for (const [qty, unit, label, amount, shown] of [[1000, "gram", "g", "$0.00025", "oz"], [4, "servings", "serving", "$0.0625", "serving"]]) {
    await page.goto(soup);
    await setYield(qty, unit);
    await page.getByText(`Cost per ${shown}`, { exact: true }).waitFor();
    await page.getByRole("link", { name: "Print with Costing", exact: true }).click();
    await costs.getByText(`Cost / ${label}`, { exact: true }).waitFor();
    assert.ok((await costs.innerText()).includes(amount));
  }
  await page.goto(`${base}/recipes`);
  const row = page.getByRole("row").filter({ hasText: "Cleanup test soup" });
  // The recipe list rounds unit costs for scanning (detail prints keep $0.0625).
  assert.match(await row.innerText(), /\$0\.063 per serving/);
  console.log("Gram precision, serving labels, direct costing link, and catalog rate labels passed.");

  await openRecipe("Allergen test soup");
  const subRecipes = page.locator("#recipe-sub-recipes");
  const quickAdd = page.locator(".recipe-quick-add");
  const child = subRecipes.getByRole("link", { name: "Allergen test sauce", exact: true });
  await child.click();
  await inspector.getByRole("heading", { name: "Allergen test sauce", exact: true }).first().waitFor();
  await inspector.getByRole("button", { name: "Close inspector", exact: true }).click();
  await inspector.waitFor({ state: "detached" });
  await quickAdd.getByRole("button", { name: "Sub-recipe", exact: true }).click();
  await quickAdd.getByRole("combobox", { name: "Search recipes…" }).fill("Allergen test sauce");
  await quickAdd.getByRole("option").filter({ hasText: "Allergen test sauce" }).click();
  const subQuantity = quickAdd.getByRole("spinbutton", { name: "Qty", exact: true });
  assert.equal(await subQuantity.inputValue(), "1");
  await subQuantity.fill("2");
  await quickAdd.getByRole("button", { name: "Update sub-recipe", exact: true }).click();
  await subRecipes.getByRole("row").filter({ hasText: "Allergen test sauce" }).getByText("2 qt", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Print with Costing", exact: true }).click();
  await costs.getByText("Cost / qt", { exact: true }).waitFor();
  await page.getByRole("button", { name: "2 times standard batch", exact: true }).click();
  const component = costs.getByRole("row").filter({ hasText: "Allergen test sauce" });
  await component.getByText("4 qt", { exact: true }).waitFor();
  assert.match(await component.innerText(), /4 qt/);
  assert.match(await component.innerText(), /\$2\.00 \/ qt/);
  assert.match(await component.innerText(), /\$8\.00/);
  await page.locator(".recipe-dossier").screenshot({ path: join(output, "subrecipe-costing.png") });
  await page.emulateMedia({ media: "print" });
  await page.pdf({ path: join(output, "subrecipe-costing.pdf"), preferCSSPageSize: true, printBackground: true });
  console.log("Nested sub-recipe unit costs and 2x batch totals passed. Review files:", output);
} catch (error) {
  await page.screenshot({ path: join(output, "failure.png"), fullPage: true });
  console.error("Recipe costing check stopped at", page.url());
  throw error;
} finally {
  await browser.close();
}
