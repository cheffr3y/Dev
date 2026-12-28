import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 4.11: paste a recipe the way ChatGPT copies it, fix what the review flags, save it once,
// then paste a second recipe and see the confirmed match remembered.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), items = [], made = [];
const item = async (name, unit, unitCost, allergens = null) => { const row = await db.item.create({ data: { name, unit, unitCost, allergens, priceUpdatedAt: new Date(), category: "Dry Goods" } }); items.push(row.id); return row; };
const table = (title, rows, method, allergens) => `Mise — Culinary Ops\n okay write it for me plz\n\n${title}\nA short description of the dish.\n\nField\tSpecification\nCategory\tSauce\nStation\tHot Line\nYield Quantity\t1\nYield Unit\tqt\nPrep Time\t10 min\nCook Time\t8–12 min\nEquipment\tSaucepan\nIngredients\nQty\tIngredient\tPrep\n${rows.map(row => row.join("\t")).join("\n")}\nMethod\n${method}\n\nCritical / Food Safety\nHot-hold at 135°F or above.\nStorage Instructions\nChill to 41°F or below.\nAllergens\nMajor Big 9: ${allergens}\n`;
try {
  const crumbs = await item(`Zorvan Crumbs ${stamp}`, "lb", 4, "wheat"), cream = await item(`Quell Cream, Heavy ${stamp}`, "quart", 5, "milk"), oil = await item(`Brindle Oil ${stamp}`, "gallon", 32);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true }), page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  const paste = async text => { await page.evaluate(value => navigator.clipboard.writeText(value), text); await page.getByRole("textbox", { name: "Recipe text" }).click(); await page.keyboard.press("Control+v"); };
  await fs.mkdir("/tmp/recipe-import-review", { recursive: true });

  await page.goto(`${base}/recipes`); await page.getByRole("link", { name: "Paste a recipe" }).click(); await page.waitForURL(`${base}/recipes/import`);
  await page.getByText("Set up ChatGPT for better matches").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Download/ }).click()]);
  const list = await fs.readFile(await download.path(), "utf8");
  assert.ok(list.includes(`- Quell Cream, Heavy ${stamp} | qt`)); assert.doesNotMatch(list, /\$/);
  await paste("How do I hold a butter sauce?"); await page.getByRole("alert").filter({ hasText: "couldn't find an ingredient list" }).waitFor();
  await page.getByRole("textbox", { name: "Recipe text" }).fill("");

  const title = `Import Sauce ${stamp}`;
  await paste(table(`${title} — 1 Qt`, [
    ["0.16 oz", `Zorvan Crumbs ${stamp}`, "Crushed fine for the filling"], ["24.00 fl oz", `Heavy quell cream ${stamp} whipping`, ""], ["8.00 oz", `Brindle oil ${stamp}`, "Warmed"],
    ["0.25 oz", `Zorvan Crumbs ${stamp}`, "Whole for the topping"], ["0.01 oz", `Glimmer zest ${stamp}`, "Finely grated"], ["to taste", "Parsley", "Chopped"],
  ], "Simmer cream — Simmer until reduced by one third, 10 minutes.\nWhisk oil — Whisk in the oil until smooth, 2 minutes.", "Milk, Wheat, Soy"));

  const line = name => page.getByRole("group", { name, exact: true });
  await page.getByText("2 of 6 ready").waitFor();
  assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), title);
  assert.equal(await page.getByLabel("Yield qty").inputValue(), "1");
  assert.equal(await page.getByLabel("Critical / food safety").inputValue(), "Hot-hold at 135°F or above.");
  await line(`Zorvan Crumbs ${stamp}`).first().getByText(/saves as one line: 0\.41 oz, "39% Crushed fine for the filling; 61% Whole for the topping"/).waitFor();
  await line(`Brindle oil ${stamp}`).getByText(/bought by the gal, so oz can't be costed\. Enter a volume/).waitFor();
  await page.getByText(/lists Soy, but none of the matched ingredients is tagged with it/).waitFor();
  await page.screenshot({ path: "/tmp/recipe-import-review/review.png", fullPage: true });

  await page.getByRole("button", { name: "Save recipe" }).click();
  await page.getByRole("alert").filter({ hasText: "4 ingredients still need you." }).waitFor();
  assert.equal(await db.recipe.count({ where: { name: title } }), 0, "nothing saves while a line is unresolved");

  await line(`Heavy quell cream ${stamp} whipping`).getByRole("button", { name: /^Yes/ }).click();
  await line(`Brindle oil ${stamp}`).getByRole("combobox", { name: /^Unit for/ }).selectOption("fl oz");
  const zest = line(`Glimmer zest ${stamp}`); await zest.getByRole("button", { name: "+ New ingredient" }).click();
  await zest.getByLabel("New ingredient category").selectOption("Produce");
  await line("Parsley").getByRole("button", { name: "Leave out Parsley" }).click();
  await page.getByText("5 of 5 ready").waitFor();
  assert.match(await line(`Brindle oil ${stamp}`).innerText(), /\$2\.00/, "8 fl oz of a $32 gallon");
  await page.screenshot({ path: "/tmp/recipe-import-review/ready.png", fullPage: true });
  await page.getByRole("button", { name: "Save recipe" }).click(); await page.waitForURL(/\/recipes\/(?!import)[a-z0-9]+\?edit=1$/);
  const saved = await db.recipe.findFirstOrThrow({ where: { name: title }, include: { items: { include: { item: true }, orderBy: { sortOrder: "asc" } } } });
  made.push(saved.id); items.push(saved.items.at(-1).itemId);
  assert.deepEqual(saved.items.map(row => [row.item.name, row.quantity, row.unit]), [[crumbs.name, 0.41, "oz"], [cream.name, 24, "fl oz"], [oil.name, 8, "fl oz"], [`Glimmer zest ${stamp}`, 0.01, "oz"]]);
  assert.equal(saved.items.at(-1).item.category, "Produce");
  assert.deepEqual([saved.category, saved.station, saved.yieldUnit, saved.prepMinutes, saved.cookMinutes, saved.storage], ["Sauce", "Hot Line", "quart", 10, 12, "Chill to 41°F or below."]);
  await page.getByText(crumbs.name).first().waitFor();
  await page.screenshot({ path: "/tmp/recipe-import-review/saved.png" });

  // Second paste: two versions in one chat, and last time's guess is now known.
  await page.goto(`${base}/recipes/import`);
  const row = [["2.00 fl oz", `Heavy quell cream ${stamp} whipping`, ""]];
  await paste(table(`Second Sauce ${stamp}`, row, "Warm cream — Warm gently, 2 minutes.", "Milk") + table(`Third Sauce ${stamp}`, row, "Warm cream — Warm gently, 3 minutes.", "Milk"));
  await page.getByText("This paste has 2 recipes. Which one?").waitFor();
  assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), `Third Sauce ${stamp}`, "the newest is picked");
  await page.getByText("Matched last time").waitFor(); await page.getByText("1 of 1 ready").waitFor();
  await page.getByText(/ingredients add up to about 0\.06 qt, but the yield says 1 qt/).waitFor();
  await page.getByLabel("Name", { exact: true }).fill(title);
  await page.getByText(/already exists\. Change this name/).waitFor();
  assert.deepEqual(errors, []);

  await page.goto(`${base}/login`); await context.clearCookies(); await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill("staff@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  await page.goto(`${base}/recipes/import`); await page.waitForURL(`${base}/`);
  console.log("Recipe import: pasted, flagged lines fixed, saved once with a combined line, match remembered, staff kept out.");
} finally {
  await db.recipe.deleteMany({ where: { id: { in: made } } }).catch(() => {});
  await db.item.deleteMany({ where: { id: { in: items } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
