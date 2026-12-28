import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";
const browser = await launchBrowser();
const db = new PrismaClient();
const fixturePrefix = "Catalog paging fixture";
const base = browserBaseUrl();
const output = "/tmp/app-navigation-review";
await mkdir(output, { recursive: true });
try {
  const context = await browser.newContext();
  await context.addCookies([{ name: "activeVenue", value: "clipboard-venue", url: base }]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email", { exact: true }).fill("admin@local.test");
  await page.getByLabel("Password", { exact: true }).fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);
  await page.waitForLoadState("networkidle");
  const nav = page.locator("header").getByRole("navigation", { name: "Main navigation" });
  assert.equal(await nav.getByRole("link", { name: "Inventory", exact: true }).count(), 0);
  assert.equal(await nav.getByRole("link", { name: "Order Guides", exact: true }).count(), 0);
  // One top bar by section: Ordering opens its first page; its pages show as tabs. Admin is in the account menu.
  assert.deepEqual(await nav.getByRole("link").evaluateAll(links => links.map(link => link.textContent.replace(/\d+$/, "").trim())),
    ["Today", "Events", "Recipes", "Kitchen", "Ordering"]);
  // A count beside Ordering is a description; the link's name stays the word you see.
  await nav.getByRole("link", { name: "Ordering", exact: true }).click();
  await page.waitForURL(`${base}/invoices`);
  await page.getByRole("heading", { name: "Invoices", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  assert.equal((await nav.locator('[aria-current="page"]').textContent()).replace(/\d+$/, ""), "Ordering");
  const tabs = page.getByRole("navigation", { name: "Ordering pages", exact: true });
  assert.deepEqual((await tabs.getByRole("link").allTextContents()).map(text => text.replace(/\d+\+?$/, "")), ["Invoices", "Ingredients", "Cleanup", "Vendors", "Monthly Tracker"]);
  assert.equal((await tabs.locator('[aria-current="page"]').textContent()).replace(/\d+\+?$/, ""), "Invoices");
  await page.screenshot({ path: `${output}/desktop-invoices.png`, caret: "initial" });
  // Hovering another section shows its pages; a page can be opened straight from there.
  await nav.getByRole("link", { name: "Events", exact: true }).hover();
  const flyout = nav.getByRole("group", { name: "Events pages", exact: true });
  await flyout.waitFor();
  assert.deepEqual(await flyout.getByRole("link").allTextContents(), ["Custom Menus", "Banquets", "Events", "Proposals", "Festivals"]);
  await page.screenshot({ path: `${output}/desktop-flyout.png`, caret: "initial" });
  await flyout.getByRole("link", { name: "Banquets", exact: true }).click();
  await page.waitForURL(`${base}/banquets`);
  await flyout.waitFor({ state: "detached" });
  // Keyboard: focusing a section opens it, Tab moves into it, Escape closes it.
  await page.mouse.move(900, 600);
  await nav.getByRole("link", { name: "Kitchen", exact: true }).focus();
  const kitchen = nav.getByRole("group", { name: "Kitchen pages", exact: true });
  await kitchen.waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Production");
  await page.keyboard.press("Escape");
  await kitchen.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Kitchen");
  // Escape must keep the menu closed, not reopen it when focus returns to the section link.
  await page.waitForTimeout(500);
  assert.equal(await kitchen.count(), 0);
  // The section you are in shows its pages as tabs, so it opens no second menu over them.
  await nav.getByRole("link", { name: "Events", exact: true }).hover();
  await page.waitForTimeout(300);
  assert.equal(await nav.getByRole("group").count(), 0);
  await page.goto(`${base}/recipes?q=Clipboard&sort=name&keep=1`);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => { window.urlStateMarker = "same-document"; });
  assert.equal(await page.getByLabel("Search recipes").inputValue(), "Clipboard");
  await page.getByLabel("Search recipes").fill("Nested");
  await page.waitForURL(url => url.searchParams.get("q") === "Nested");
  await page.getByLabel("Sort recipes").selectOption("cost");
  await page.waitForURL(url => url.searchParams.get("sort") === "cost");
  await page.goBack();
  await page.waitForURL(url => url.searchParams.get("sort") === "name");
  await page.waitForFunction(() => document.querySelector('select[aria-label="Sort recipes"]')?.value === "name");
  assert.equal(await page.getByLabel("Sort recipes").inputValue(), "name");
  await page.getByRole("button", { name: /^Clipboard Nested Dish/ }).click();
  await page.getByRole("heading", { name: "Clipboard Nested Dish", exact: true }).waitFor();
  await page.getByRole("button", { name: "Quick look" }).or(page.getByRole("link", { name: "Quick look" })).click();
  const inspector = page.getByRole("dialog");
  await inspector.getByRole("heading", { name: "Clipboard Nested Dish", exact: true }).first().waitFor();
  assert.equal(new URL(page.url()).searchParams.get("keep"), "1");
  const deepLink = page.url();
  await inspector.getByRole("link", { name: "Clipboard Sauce", exact: true }).click();
  await inspector.getByRole("heading", { name: "Clipboard Sauce", exact: true }).first().waitFor();
  await page.goBack();
  await inspector.getByRole("heading", { name: "Clipboard Nested Dish", exact: true }).first().waitFor();
  await page.goForward();
  await inspector.getByRole("heading", { name: "Clipboard Sauce", exact: true }).first().waitFor();
  assert.equal(await page.evaluate(() => window.urlStateMarker), "same-document");
  await page.goto(deepLink);
  await page.waitForLoadState("networkidle");
  await inspector.getByRole("heading", { name: "Clipboard Nested Dish", exact: true }).first().waitFor();
  await inspector.getByLabel("Standard yield quantity", { exact: true }).fill("0");
  // Browser navigation must retain invalid/unsaved edits just like Close.
  await page.evaluate(() => history.pushState(null, "", location.href + "&checkpoint=1"));
  await page.goBack();
  await inspector.getByRole("alert").filter({ hasText: "Some edits have not saved" }).waitFor();
  assert.equal(await inspector.getByLabel("Standard yield quantity", { exact: true }).inputValue(), "0");
  await inspector.getByRole("button", { name: "Discard unsaved edits and close", exact: true }).click();
  await inspector.waitFor({ state: "detached" });
  assert.equal(new URL(page.url()).searchParams.get("q"), "Nested");
  await page.goto(`${base}/items?q=Clipboard&category=Dairy`);
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => document.querySelector('input[aria-label="Search ingredients"]')?.value === "Clipboard");
  assert.equal(await page.getByLabel("Search ingredients").inputValue(), "Clipboard");
  await page.evaluate(() => { window.urlStateMarker = "ingredient-navigation"; });
  await page.getByLabel("Search ingredients").fill("Butter");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("q") === "Butter");
  await page.goBack();
  await page.waitForURL(url => url.searchParams.get("q") === "Clipboard");
  await page.waitForFunction(() => document.querySelector('input[aria-label="Search ingredients"]')?.value === "Clipboard");
  assert.equal(await page.getByLabel("Search ingredients").inputValue(), "Clipboard");
  assert.equal(await page.evaluate(() => window.urlStateMarker), "ingredient-navigation");

  await db.item.createMany({ data: Array.from({ length: 42 }, (_, i) => ({
    name: `${fixturePrefix} ${String(i + 1).padStart(2, "0")}`,
    category: "Dairy",
    unit: "lb",
  })) });
  await page.getByLabel("Search ingredients").fill(fixturePrefix);
  await page.getByLabel("Review filter").selectOption("missing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByText("Showing 1–40 of 42 ingredients", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Next page", exact: true }).click();
  await page.getByText("Showing 41–42 of 42 ingredients", { exact: true }).waitFor();
  const ingredientUrl = new URL(page.url());
  assert.equal(ingredientUrl.searchParams.get("category"), "Dairy");
  assert.equal(ingredientUrl.searchParams.get("flag"), "missing");
  assert.equal(ingredientUrl.searchParams.get("page"), "2");
  await page.screenshot({ path: `${output}/desktop-ingredients.png`, caret: "initial" });

  await page.setViewportSize({ width: 390, height: 844 });
  const results = page.getByRole("list", { name: "Ingredient results" });
  assert.equal(await results.getByRole("listitem").count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: `${output}/mobile-ingredients.png`, caret: "initial" });
  const ingredientLink = results.getByRole("link", { name: `${fixturePrefix} 41`, exact: true });
  await ingredientLink.click();
  await inspector.getByRole("heading", { name: `${fixturePrefix} 41`, exact: true }).waitFor();
  await inspector.getByRole("button", { name: "Close inspector", exact: true }).click();
  await inspector.waitFor({ state: "detached" });
  assert.equal(page.url(), ingredientUrl.href);
  assert.ok(await ingredientLink.evaluate(link => document.activeElement === link));
  await page.getByLabel("Review filter").selectOption("current");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByText("No ingredients match your filters.", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.has("page"), false);
  await page.getByRole("link", { name: "Reset filters", exact: true }).click();
  await page.waitForURL(`${base}/items`);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.goto(`${base}/vendors/invoices?q=nonexistent&vendor=unknown&sort=oldest&id=missing`);
  await page.waitForLoadState("networkidle");
  await page.waitForURL(url => url.pathname === "/invoices");
  assert.equal(new URL(page.url()).searchParams.get("vendor"), "unknown");
  assert.equal(new URL(page.url()).searchParams.get("id"), "missing");
  await page.waitForFunction(() => document.querySelector('input[name="q"]')?.value === "nonexistent");
  assert.equal(await page.getByLabel("Search invoices", { exact: true }).inputValue(), "nonexistent");
  assert.equal(await page.getByLabel("Invoice order", { exact: true }).inputValue(), "oldest");
  await page.getByLabel("Search invoices", { exact: true }).fill("new search");
  await page.getByRole("button", { name: "Filter invoices", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("q") === "new search");
  assert.equal(new URL(page.url()).searchParams.get("id"), "missing");
  await page.goBack();
  await page.waitForURL(url => url.searchParams.get("q") === "nonexistent");
  await page.waitForFunction(() => document.querySelector('input[name="q"]')?.value === "nonexistent");
  assert.equal(await page.getByLabel("Search invoices", { exact: true }).inputValue(), "nonexistent");
  await page.getByRole("button", { name: "Search or jump to", exact: true }).click();
  await page.getByRole("combobox", { name: "Search actions, recipes & ingredients", exact: true }).fill("Clipboard Nested Dish");
  await page.getByRole("option").filter({ hasText: "Clipboard Nested Dish" }).click();
  await page.waitForURL(url => url.pathname === "/recipes" && url.searchParams.get("inspect") === "recipe:clipboard-dish");
  await inspector.getByRole("heading", { name: "Clipboard Nested Dish", exact: true }).first().waitFor();
  await page.goto(`${base}/invoices`);
  await page.waitForLoadState("networkidle");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
  await drawer.waitFor();
  assert.equal((await drawer.locator('[aria-current="page"]').textContent()).replace(/\d+$/, ""), "Ordering");
  await page.screenshot({ path: `${output}/mobile-navigation.png`, animations: "disabled", caret: "initial" });
  await drawer.getByRole("link", { name: "Recipes", exact: true }).click();
  await page.waitForURL(`${base}/recipes`);
  await drawer.waitFor({ state: "hidden" });
  await page.getByRole("navigation", { name: "Recipes pages", exact: true }).getByRole("link", { name: "Home Meal Replacement", exact: true }).click();
  await page.waitForURL(`${base}/to-go`);
  await page.getByRole("heading", { name: "HMR Rollouts", exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const role of ["manager", "staff"]) {
    const roleContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const rolePage = await roleContext.newPage();
    await rolePage.goto(`${base}/login`);
    await rolePage.waitForLoadState("networkidle");
    await rolePage.getByLabel("Email", { exact: true }).fill(`${role}@local.test`);
    await rolePage.getByLabel("Password", { exact: true }).fill("local-smoke-only");
    await rolePage.getByRole("button", { name: "Sign in", exact: true }).click();
    await rolePage.waitForURL(`${base}/`);
    await rolePage.getByRole("button", { name: "Open navigation", exact: true }).click();
    const roleDrawer = rolePage.getByRole("dialog", { name: "Navigation", exact: true });
    await roleDrawer.waitFor();
    assert.equal(await roleDrawer.getByRole("link", { name: "Admin", exact: true }).count(), role === "manager" ? 1 : 0);
    await roleDrawer.getByRole("link", { name: "Ordering", exact: true }).click();
    await rolePage.waitForURL(`${base}/${role === "manager" ? "invoices" : "items"}`);
    const roleTabs = rolePage.getByRole("navigation", { name: "Ordering pages", exact: true });
    assert.equal(await roleTabs.getByRole("link", { name: "Inventory", exact: true }).count(), 0);
    assert.equal(await roleTabs.getByRole("link", { name: "Order Guides", exact: true }).count(), 0);
    assert.equal(await roleTabs.getByRole("link", { name: "Invoices", exact: true }).count(), role === "manager" ? 1 : 0);
    if (role === "staff") await rolePage.goto(`${base}/invoices`);
    // Staff are sent to Today (Daily Prep is hidden since 2026-11-29).
    await rolePage.waitForURL(`${base}/${role === "manager" ? "invoices" : ""}`);
    await roleContext.close();
  }
  console.log("URL filters, inspector history, invoice legacy redirects/filter history, desktop/mobile navigation, HMR naming, and role restrictions passed.");
} finally {
  await browser.close();
  try {
    await db.item.deleteMany({ where: { name: { startsWith: fixturePrefix } } });
  } finally {
    await db.$disconnect();
  }
}
