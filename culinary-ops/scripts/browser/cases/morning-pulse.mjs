import { launchBrowser, browserBaseUrl } from "../harness.mjs";
// Run through MORNING_PULSE_BROWSER_SMOKE=1 PREP_BROWSER_SMOKE=1 bash scripts/test-prep-postgres.sh.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { pulseDates } from "../../../lib/dashboard/morning-pulse.ts";

const base = browserBaseUrl(), db = new PrismaClient();
const output = process.env.PULSE_REVIEW_DIR || "/tmp/morning-pulse-review";
await mkdir(output, { recursive: true });
const browser = await launchBrowser();
const errors = [];
async function login(role, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill(`${role}@local.test`);
  await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);
  await page.getByRole("heading", { name: "Today", exact: true }).waitFor();
  return page;
}
async function open(page, query = "") {
  const input = page.getByRole("combobox", { name: "Search actions, recipes & ingredients", exact: true });
  // The shortcut listener attaches after hydration; a key pressed right after navigation can be missed.
  for (let attempt = 0; ; attempt++) {
    await page.keyboard.press("Control+k");
    try { await input.waitFor({ timeout: 2000 }); break; } catch (error) { if (attempt >= 4) throw error; }
  }
  await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "combobox");
  if (query) await input.fill(query);
  return input;
}
try {
  const admin = await login("admin");
  for (const name of ["Costing & price integrity", "This week’s event & banquet load", "Menu margin watchlist"]) await admin.getByRole("heading", { name, exact: true }).waitFor();
  // Daily Prep is hidden since the commissary closed (2026-11-29): no prep card, closeout links or prep button on Today.
  assert.equal(await admin.getByRole("heading", { name: "Prep & closeout queue", exact: true }).count(), 0);
  assert.equal(await admin.locator("main").getByRole("link", { name: /daily prep|closeout/i }).count(), 0);
  // Roadmap 4.9: a ranked "Needs you now" list and the next 72 hours.
  const needs = admin.locator('[aria-label="Needs you now"]');
  await needs.getByRole("heading", { name: "Needs you now", exact: true }).waitFor();
  const firstTitle = await needs.locator("ol > li").first().innerText();
  assert.match(firstTitle, /^Now\b/, "the most urgent item comes first");
  await needs.getByRole("link", { name: /Pulse Today Event: no menu linked/ }).waitFor();
  assert.match(await needs.getByRole("link", { name: /Pulse Today Event: no menu linked/ }).getAttribute("href"), /^\/events\//);
  await needs.getByRole("link", { name: /Pulse Shared Festival: no dishes yet/ }).waitFor();
  const next72 = needs.locator('[aria-label="Next 72 hours"]');
  await next72.getByText("Pulse Today Banquet", { exact: true }).waitFor();
  for (const hidden of ["Pulse Last Day Banquet", "Pulse Excluded Past", "Pulse Excluded Cancelled"]) assert.equal(await next72.getByText(hidden, { exact: true }).count(), 0, `${hidden} is not in the next 72 hours`);
  // The week's load card (names also appear in the work list and the next 72 hours).
  const week = admin.locator('[aria-label="This week’s load"]');
  for (const name of ["Pulse Today Banquet", "Pulse Last Day Banquet", "Pulse Shared Festival"]) await week.getByText(name, { exact: true }).waitFor();
  // Today shows every venue (Jeff, 2026-11-29): another venue's banquet is listed; past, cancelled and completed ones are not.
  await next72.getByText("Pulse Excluded Venue", { exact: true }).waitFor();
  for (const hidden of ["Pulse Excluded Past", "Pulse Excluded Boundary", "Pulse Excluded Cancelled", "Pulse Excluded Completed"]) assert.equal(await admin.getByText(hidden, { exact: true }).count(), 0, `${hidden} stays off Today`);
  // All venues: the other venue's active menu counts too, so its copy of the dish is listed as well.
  const watch = admin.locator("div").filter({ has: admin.getByRole("heading", { name: "Menu margin watchlist", exact: true }) });
  await watch.getByText("Pulse Dinner Menu", { exact: true }).first().waitFor();
  await watch.getByText("pulse-other", { exact: true }).first().waitFor();
  await admin.getByText("50.0%", { exact: true }).first().waitFor();
  await admin.getByText(/dish(es)? needs? price/).first().waitFor();
  await admin.screenshot({ path: `${output}/dashboard-desktop.png`, fullPage: true });
  // The Cleanup backlog is no longer explained on Today; it sits beside Cleanup.
  assert.equal(await admin.locator("main").getByText(/number beside Ordering/).count(), 0);
  await admin.getByRole("link", { name: "Review ingredient integrity" }).click();
  await admin.waitForURL(/\/cleanup#integrity/);
  const integrity = admin.locator("#integrity");
  await integrity.getByRole("link", { name: "Pulse Missing Details", exact: true }).waitFor();
  assert.equal(await integrity.getByText("Pulse Unused Missing", { exact: true }).count(), 0);
  await integrity.getByRole("link", { name: "Pulse Missing Details", exact: true }).click();
  await admin.waitForURL(/items\/[a-z0-9]+$/);
  await admin.goto(base);

  await open(admin);
  for (const hidden of ["Export Prep Accounting XLSX", "Open Daily Closeout", "Open Daily Prep"]) assert.equal(await admin.getByRole("option").filter({ hasText: hidden }).count(), 0);
  await admin.screenshot({ path: `${output}/action-center.png`, fullPage: true });
  const input = admin.getByRole("combobox", { name: "Search actions, recipes & ingredients", exact: true });
  await input.fill("new recipe");
  await admin.keyboard.press("Enter");
  await admin.waitForURL(/recipes\?new=1#new-recipe/);
  await admin.locator('#new-recipe input[name="name"]').waitFor({ state: "visible" });
  assert.equal(await admin.locator("#new-recipe").getAttribute("open"), "");
  // Closing drops ?new=1, so a refresh does not reopen it; ⌘K reopens it on the page.
  await admin.keyboard.press("Escape");
  await admin.waitForURL(`${base}/recipes`);
  await open(admin, "new recipe");
  await admin.keyboard.press("Enter");
  await admin.locator('#new-recipe input[name="name"]').waitFor({ state: "visible" });

  await open(admin, "not-a-real-result-xyz");
  await admin.keyboard.press("ArrowDown");
  await admin.keyboard.press("ArrowUp");
  await admin.getByRole("combobox", { name: "Search actions, recipes & ingredients", exact: true }).fill("open cleanup");
  await admin.keyboard.press("ArrowDown");
  await admin.keyboard.press("Enter");
  await admin.waitForURL(/\/cleanup$/);
  await admin.getByRole("heading", { name: "Cleanup", exact: true }).waitFor();
  console.log("Dashboard, integrity links, keyboard recovery after empty results, new-recipe form and Cleanup action passed; prep entry points are hidden.");

  // Escape returns focus to the search button.
  await open(admin, "print this week's");
  await admin.keyboard.press("Escape");
  assert.equal(await admin.getByRole("button", { name: "Search or run an action…", exact: true }).evaluate(el => document.activeElement === el), true);

  // Stub the browser dialog, then verify the action actually calls print once.
  await admin.addInitScript(() => { window.__pulsePrints = 0; window.print = () => { window.__pulsePrints++; }; });
  await admin.goto(base);
  await open(admin, "print this week's");
  await admin.keyboard.press("Enter");
  await admin.waitForURL(/banquets\/week\/\d{4}-\d{2}-\d{2}\/packet/);
  await admin.waitForFunction(() => window.__pulsePrints === 1);
  assert.equal(new URL(admin.url()).searchParams.has("print"), false);
  await admin.reload();
  await admin.getByRole("button", { name: "Print event cook packets", exact: true }).waitFor();
  assert.equal(await admin.evaluate(() => window.__pulsePrints), 0);
  await admin.emulateMedia({ media: "print" });
  assert.equal(await admin.locator("header.no-print").isVisible(), false);
  await admin.pdf({ path: `${output}/weekly-packet.pdf`, format: "Letter", printBackground: true });
  console.log("Focus restoration, auto-print, no repeat print on reload, and print styling passed.");

  for (const role of ["manager", "staff"]) {
    const page = await login(role);
    assert.equal(await page.getByRole("link", { name: "Open today’s closeout" }).count(), 0);
    if (role === "staff") assert.equal(await page.locator('[aria-label="Needs you now"]').getByText(/invoice/i).count(), 0, "staff see no invoice items");
    await open(page);
    assert.equal(await page.getByRole("option").filter({ hasText: "Export Prep Accounting XLSX" }).count(), 0);
    assert.equal(await page.getByRole("option").filter({ hasText: "Open Daily Closeout" }).count(), 0);
    assert.equal(await page.getByRole("option").filter({ hasText: "New Recipe" }).count(), role === "manager" ? 1 : 0);
    assert.equal(await page.getByRole("option").filter({ hasText: "Merge Duplicate Items" }).count(), role === "manager" ? 1 : 0);
    await page.keyboard.press("Escape");
    if (role === "staff") {
      await page.getByRole("link", { name: "Review ingredient integrity" }).click();
      await page.waitForURL(/items\?flag=integrity/);
      await page.getByRole("link", { name: "Pulse Missing Details", exact: true }).waitFor();
      assert.equal(await page.getByText("Pulse Unused Missing", { exact: true }).count(), 0);
    }
  }
  const mobile = await login("staff", { width: 390, height: 844 });
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await mobile.screenshot({ path: `${output}/dashboard-mobile.png`, fullPage: true });
  await mobile.getByRole("button", { name: "Search or run an action…", exact: true }).click();
  await mobile.getByRole("combobox", { name: "Search actions, recipes & ingredients", exact: true }).fill("cleanup");
  await mobile.getByRole("option").filter({ hasText: "Open Cleanup" }).click();
  await mobile.waitForURL(/\/cleanup$/);

  // Counts and alerts agree across screens. These records are removed again in the finally block.
  const day = pulseDates().start, other = "pulse-other-venue";
  await db.item.createMany({ data: [
    { id: "agree-bun", name: "Agree Bun", unit: "each", unitCost: 0 }, // only on a custom menu
    { id: "agree-butter-1", name: "Agree Butter", unit: "lb", unitCost: 0 }, { id: "agree-butter-2", name: "Agree Butter", unit: "lb", unitCost: 0 },
  ] });
  await db.recipe.create({ data: { id: "agree-dish", name: "Agree Dish", prodCode: "AGREE", yieldQty: 1, yieldUnit: "each", items: { create: [1, 2].map(n => ({ itemId: `agree-butter-${n}`, quantity: 1, unit: "lb" })) } } });
  const menu = (id, name, data, lines) => db.customMenu.create({ data: { id, name, date: day, status: "CONFIRMED", venueId: other, ...data, items: { create: lines } } });
  const dish = { recipeId: "agree-dish", portionQty: 1, portionUnit: "each" };
  await menu("agree-orders", "Agree Orders Menu", { style: "A_LA_CARTE" }, [{ ...dish, expectedOrders: 40 }, { itemId: "agree-bun", portionQty: 1, portionUnit: "each", expectedOrders: 25 }]);
  await menu("agree-blank", "Agree Blank Menu", { style: "A_LA_CARTE" }, [dish]);
  await menu("agree-ticket", "Agree Ticket Menu", { style: "TICKETED" }, [dish]);
  await menu("agree-draft", "Agree Draft Menu", { style: "PER_GUEST", guestCount: 10, status: "DRAFT" }, [dish]);
  await db.event.create({ data: { id: "agree-event", name: "Agree Linked Event", venueId: other, date: day, customMenuId: "agree-orders" } });
  await db.invoiceDocument.create({ data: { id: "agree-invoice", filename: "agree.pdf", fileHash: "agree-invoice", mime: "application/pdf", data: new Uint8Array([1]), preview: new Uint8Array([1]), originalBytes: 1, storedBytes: 1, pages: 1, createdBy: "fixture", reviewState: "NEEDS_ATTENTION" } });
  const count = async locator => Number((await locator.innerText()).match(/\d+/)[0]);

  await admin.emulateMedia({ media: null });
  await admin.goto(base);
  await needs.getByRole("link", { name: /Agree Blank Menu: expected orders not entered/ }).waitFor();
  await needs.getByRole("link", { name: /Agree Ticket Menu: guests not entered/ }).waitFor();
  for (const name of [/Agree Orders Menu: /, /Agree Blank Menu: guests/, /Agree Linked Event: /]) assert.equal(await needs.getByRole("link", { name }).count(), 0, `${name} has nothing missing`);
  await next72.getByText("Custom menu", { exact: false }).filter({ hasText: "65 expected orders" }).first().waitFor();
  // The card lists the first seven rows by date then name, so "Agree …" rows sort to the top of today.
  await week.getByRole("link", { name: /Agree Linked Event.*65 expected orders/ }).waitFor();
  assert.equal(await week.getByText("Agree Orders Menu", { exact: true }).count(), 0, "a linked menu isn't listed twice");
  assert.equal(await week.getByText("Agree Draft Menu", { exact: true }).count(), 0, "drafts stay out of the weekly load");
  await week.getByRole("link", { name: /Agree Blank Menu.*expected orders not entered/ }).waitFor();
  await admin.screenshot({ path: `${output}/today-agree.png`, fullPage: true });
  await needs.getByText(/Agree Butter \(2 records\)/).first().waitFor();
  const integrityTotal = await count(admin.locator("main p", { hasText: "missing a price, unit or vendor" }).last());

  // The red number is the invoices that need attention, on the page the link opens.
  const ordering = admin.locator("aside").getByRole("link", { name: "Ordering", exact: true });
  const red = Number((await ordering.innerText()).match(/\d+/)[0]);
  assert.equal(red, await db.invoiceDocument.count({ where: { reviewState: "NEEDS_ATTENTION" } }));
  assert.match(await ordering.evaluate(link => document.getElementById(link.getAttribute("aria-describedby")).textContent), /^\d+ invoices? needs? attention$/);
  await ordering.click();
  await admin.waitForURL(/\/invoices$/);
  assert.equal(await count(admin.getByRole("navigation", { name: "Invoice status filters", exact: true }).getByRole("link", { name: /Needs attention/ })), red);
  const cleanupTab = admin.getByRole("navigation", { name: "Ordering pages", exact: true }).getByRole("link", { name: "Cleanup", exact: true });
  const backlog = await count(cleanupTab);
  await admin.screenshot({ path: `${output}/ordering-badges.png` });
  await cleanupTab.click();
  await admin.waitForURL(/\/cleanup$/);
  await admin.getByText(new RegExp(`\\b${backlog} ingredients? used in recipes needs? a label check or a price`)).filter({ visible: true }).first().waitFor();
  assert.equal(await count(admin.getByRole("heading", { name: /^Missing a price, unit or vendor \(/ })), integrityTotal, "Cleanup and Today share one integrity count");
  const noPrice = await count(admin.getByRole("heading", { name: /^No price \(/ }));
  await admin.goto(`${base}/recipes`);
  await admin.getByText(new RegExp(`\\b${noPrice} ingredients in recipes have no price`)).waitFor();
  await admin.goto(`${base}/custom-menus/agree-orders`);
  await admin.getByText(/3 ingredients on this menu have no price/).waitFor();
  await admin.getByText(/3 ingredients on this menu need their allergens/).waitFor();

  const staff = await login("staff");
  const staffOrdering = staff.locator("aside").getByRole("link", { name: "Ordering", exact: true });
  assert.equal((await staffOrdering.innerText()).trim(), "Ordering", "staff can't open Invoices, so they get no red number");
  console.log("À la carte alerts, the weekly load, badges and shared counts agree across Today, Invoices, Cleanup, Recipes and the menu.");
  assert.deepEqual(errors, []);
  console.log(`Role restrictions, mobile layout and touch action passed. Browser artifacts: ${output}`);
} finally {
  await db.event.deleteMany({ where: { id: "agree-event" } });
  await db.customMenu.deleteMany({ where: { id: { startsWith: "agree-" } } });
  await db.recipe.deleteMany({ where: { id: "agree-dish" } });
  await db.item.deleteMany({ where: { id: { startsWith: "agree-" } } });
  await db.invoiceDocument.deleteMany({ where: { id: "agree-invoice" } });
  await db.$disconnect();
  await browser.close();
}
