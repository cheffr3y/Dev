import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// The top bar, the account menu, returning to a page after sign-in, and wide tables with long names.
const base = browserBaseUrl(), browser = await launchBrowser(), db = new PrismaClient(), out = "/tmp/shell-review", stamp = Date.now();
await mkdir(out, { recursive: true });
const errors = [], prefix = `Shell fixture ${stamp}`, category = `Sandwiches, Salads & Shared Test Plates ${stamp}`;
const long = [
  "Twelve-Hour Smoked Test Brisket Sandwich with Pickled Mustard Seed, Horseradish Cream and Crispy Shallots",
  "Beer-Battered Test Cheese Curds with Hot Honey, Dill Pollen and Buttermilk Ranch",
  "Wood-Roasted Test Mushroom Flatbread with Whipped Ricotta, Charred Leek and Aged Balsamic",
];
async function open(path, role, viewport = { width: 1440, height: 900 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}${path}`);
  await page.waitForURL(url => url.pathname === "/login");
  await page.getByLabel("Email").fill(`${role}@local.test`); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(url => url.pathname !== "/login");
  return page;
}
let itemId;
try {
  // Asked for a filtered page while signed out: land on that page, filters and all.
  const admin = await open("/recipes?q=Clipboard&sort=name", "admin");
  assert.equal(new URL(admin.url()).pathname + new URL(admin.url()).search, "/recipes?q=Clipboard&sort=name");

  const account = admin.getByRole("button", { name: "Your account", exact: true });
  const pages = admin.getByRole("navigation", { name: "Admin pages in your account menu", exact: true });
  await account.click();
  assert.deepEqual(await pages.getByRole("link").allTextContents(), ["Venues & rooms", "Users"]);
  await admin.keyboard.press("Escape"); await pages.waitFor({ state: "hidden" });
  assert.ok(await account.evaluate(button => document.activeElement === button), "Escape returns to the button");
  await account.click(); await admin.mouse.click(700, 700); await pages.waitFor({ state: "hidden" });
  await account.click(); await pages.getByRole("link", { name: "Users", exact: true }).click();
  await admin.waitForURL(`${base}/admin/users`); await pages.waitFor({ state: "hidden" });

  for (const [role, expected] of [["manager", ["Venues & rooms"]], ["staff", []]]) {
    const page = await open("/recipes", role);
    await page.getByRole("button", { name: "Your account", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    assert.deepEqual(await page.getByRole("navigation", { name: "Admin pages in your account menu", exact: true }).getByRole("link").allTextContents(), expected);
    if (role === "staff") {
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await page.waitForURL(url => url.pathname === "/login");
    }
    await page.context().close();
  }
  console.log("Sign-in returns to the page asked for; the account menu follows the role, closes, and signs out.");

  itemId = (await db.item.create({ data: { name: `${prefix} ingredient`, unit: "lb", unitCost: 7.25, priceUpdatedAt: new Date() } })).id;
  for (const [index, name] of long.entries()) await db.recipe.create({ data: {
    name: `${prefix} ${name}`, prodCode: `Y${index}${String(stamp).slice(-6)}`, category, station: "Garde Manger", yieldQty: 12, yieldUnit: "4 oz portions", menuPrice: 118.5,
    items: { create: { itemId, quantity: 140, unit: "lb" } },
  } });
  for (const width of [1440, 1280, 1024, 768]) {
    await admin.setViewportSize({ width, height: 900 });
    await admin.goto(`${base}/recipes?q=${encodeURIComponent(prefix)}`);
    const header = admin.getByRole("columnheader", { name: "Food %", exact: true });
    await header.waitFor();
    const fit = await header.evaluate(cell => {
      const box = cell.closest("table").parentElement, right = box.getBoundingClientRect().right;
      return { hidden: Math.round(Math.max(...[...cell.closest("table").querySelectorAll("th:last-child, td:last-child, td:last-child > *")].map(x => x.getBoundingClientRect().right)) - right),
        page: document.documentElement.scrollWidth - innerWidth, bar: Math.round(document.querySelector("header").getBoundingClientRect().height) };
    });
    await admin.screenshot({ path: `${out}/recipes-${width}.png` });
    if (width >= 1280) assert.ok(fit.hidden <= 0, `Food % is cut off by ${fit.hidden}px at ${width}`);
    else if (fit.hidden > 0) console.log(`note: Food % needs a sideways scroll inside the table at ${width}`);
    assert.ok(fit.page <= 0, `the page scrolls sideways at ${width}`);
    assert.ok(fit.bar <= 64, `the top bar stays on one line at ${width}`);
    assert.equal(await admin.getByRole("button", { name: "Open navigation", exact: true }).isVisible(), width < 1024);
  }
  console.log("Long recipe names never push Food % out of view at 1280 or 1440; the top bar stays on one line.");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await db.recipe.deleteMany({ where: { name: { startsWith: prefix } } });
  if (itemId) await db.item.delete({ where: { id: itemId } });
  await db.$disconnect();
}
