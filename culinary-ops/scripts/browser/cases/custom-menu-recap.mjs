import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// After the event: results go in against a locked projection, and later prices leave the recap alone.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), menus = [], recipes = [], items = [];
const open = async (email) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1100 } })).newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
try {
  const line = async (title, section, sortOrder, unitCost, menuPrice, expectedOrders) => {
    const item = await db.item.create({ data: { name: `${title} base ${stamp}`, unit: "each", unitCost, priceUpdatedAt: new Date(), allergenReviewedAt: new Date(), category: "Dry goods" } }); items.push(item.id);
    const recipe = await db.recipe.create({ data: { name: `${title} ${stamp}`, prodCode: `R${sortOrder}${String(stamp).slice(-6)}`, yieldQty: 1, yieldUnit: "each", items: { create: { itemId: item.id, quantity: 1, unit: "each" } } } }); recipes.push(recipe.id);
    return { recipeId: recipe.id, menuTitle: title, section, sortOrder, portionQty: 1, portionUnit: "each", menuPrice, expectedOrders };
  };
  const dishes = [await line("Bisque", "Starters", 0, 3, 14, 28), await line("Oysters", "Starters", 1, 9, 30, 12), await line("Tenderloin", "Mains", 2, 10, 45, 40), await line("Frites", "Mains", 3, 14, 50, 34)];
  const make = async (name, date, data = {}) => { const menu = await db.customMenu.create({ data: { name: `${name} ${stamp}`, style: "A_LA_CARTE", status: "CONFIRMED", targetFcp: 25, notes: "Private note", date: new Date(date), items: { create: dishes }, ...data } }); menus.push(menu.id); return menu; };
  const menu = await make("Recap", "2026-01-02"), later = await make("Later", "2099-01-02");
  const url = `${base}/custom-menus/${menu.id}`, page = await open("admin@local.test"), staff = await open("staff@local.test");

  await page.goto(`${base}/custom-menus/${later.id}`); await page.getByRole("heading", { level: 1 }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Enter results" }).count(), 0, "not before the event");
  await staff.goto(`${url}/recap`); await staff.getByText("No results entered yet.").waitFor(); assert.equal(await staff.getByRole("button", { name: "Save results" }).count(), 0);

  await page.goto(url); await page.getByRole("link", { name: "Enter results" }).click(); await page.waitForURL(`${url}/recap`);
  const sold = (title) => page.getByLabel(`${title}: sold`), sales = (title) => page.getByLabel(`${title}: net sales`);
  const save = () => page.getByRole("button", { name: "Save results" }).click();
  await sold("Bisque").fill("31"); await sold("Oysters").fill("ten"); await save();
  await page.getByText("Oysters: sold needs a number, zero or more.").waitFor();
  assert.equal(await sold("Bisque").inputValue(), "31", "an error keeps what was typed"); assert.equal((await db.customMenu.findUniqueOrThrow({ where: { id: menu.id } })).recap, null);
  await sold("Oysters").fill("9"); await sold("Tenderloin").fill("46"); await page.screenshot({ path: "/tmp/custom-menu-results.png", fullPage: true }); await save();
  await page.getByText("The totals aren’t finished.").waitFor(); await page.getByText("Not yet", { exact: true }).first().waitFor();
  await sold("Frites").fill("29"); await sales("Frites").fill("$1,400"); await page.getByLabel(/^Guests served/).fill("80"); await page.getByLabel(/^Notes for the team/).fill("Tenderloin ran out at 9:30."); await save();

  const results = page.locator("dl[aria-label='Results']");
  await results.getByText("$4,174", { exact: true }).waitFor(); // 31×14 + 9×30 + 46×45 + 1,400
  // Projected 392+360+1,800+1,700 = 4,252; cost 84+108+400+476 = 1,068. Actual cost 93+81+460+406 = 1,040.
  assert.match((await results.innerText()).replace(/\s+/g, " "), /\$4,174 Projected \$4,252 \(−\$78\).*\$3,134 Projected \$3,184 \(−\$50\).*24\.9% Projected 25\.1%.*115 Projected 114 \(\+1\)/i);
  await page.locator("section p", { hasText: "Tenderloin ran out at 9:30." }).waitFor();
  assert.equal(await page.getByText("Private note").count(), 0, "internal menu notes stay off the recap");

  // Later prices and menu edits leave it alone until asked.
  await db.item.update({ where: { id: items[2] }, data: { unitCost: 20 } }); await db.customMenuItem.updateMany({ where: { customMenuId: menu.id, menuTitle: "Bisque" }, data: { expectedOrders: 1 } });
  await staff.goto(`${url}/recap`); const seen = staff.locator("dl[aria-label='Results']"); await seen.getByText("$3,134", { exact: true }).waitFor(); assert.match(await seen.innerText(), /Projected 114/);
  assert.equal(await staff.getByText("Edit results and notes").count(), 0);
  await page.emulateMedia({ media: "print" }); await page.pdf({ path: "/tmp/custom-menu-recap.pdf", format: "Letter", margin: { top: "0.5in", bottom: "0.5in", left: "0.5in", right: "0.5in" } }); await page.emulateMedia({ media: "screen" });
  await page.screenshot({ path: "/tmp/custom-menu-recap.png", fullPage: true });

  // A page left open can't overwrite newer results.
  const stale = await open("admin@local.test"); await stale.goto(`${url}/recap`);
  await page.getByText("Edit results and notes").click(); await page.getByRole("button", { name: "Update from menu" }).click();
  await results.getByText("$2,674", { exact: true }).waitFor(); assert.match(await results.innerText(), /Projected 87/);
  await stale.getByText("Edit results and notes").click(); await stale.getByRole("button", { name: "Save results" }).click(); await stale.getByText(/Someone else saved results/).waitFor();
  await page.goto(url); await page.getByRole("link", { name: "View recap" }).waitFor();
  console.log("Custom menu recap: results against a locked projection, errors keep typing, stale saves refused, staff read only.");
} finally {
  await db.customMenu.deleteMany({ where: { id: { in: menus } } }).catch(() => {});
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
