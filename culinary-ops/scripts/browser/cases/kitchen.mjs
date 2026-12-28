import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { chicagoToday } from "../../../lib/prep/prep-dates.ts";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// The prep timeline: amounts and starts for one event, no time invented, prep done kept per event,
// by-products short, and who can change what. Then the same event as Today's headline.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser(), errors = [];
const at = (days) => new Date(Date.parse(`${chicagoToday()}T00:00:00Z`) + days * 86400000);
const open = async (role, viewport = { width: 1440, height: 1000 }) => {
  const page = await (await browser.newContext({ viewport })).newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(`${role}@local.test`); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
try {
  await db.item.create({ data: { id: "kit-milk", name: "Kitchen Milk", unit: "qt", unitCost: 1, priceUpdatedAt: new Date() } });
  await db.recipe.create({ data: { id: "kit-ricotta", name: "Kitchen Ricotta", prodCode: "KITRIC", yieldQty: 4, yieldUnit: "lb", instructions: "Warm the milk 20 to 25 minutes.\nStrain 2 hours.", items: { create: { itemId: "kit-milk", quantity: 8, unit: "qt" } }, byproducts: { create: { id: "kit-whey", name: "Kitchen Whey", quantity: 6, unit: "qt" } } } });
  await db.recipe.create({ data: { id: "kit-braise", name: "Kitchen Braise", prodCode: "KITBRA", yieldQty: 1, yieldUnit: "lb", instructions: "Sear, then braise.", items: { create: { itemId: "kit-milk", quantity: 0.5, unit: "qt" } }, byproductUses: { create: { byproductId: "kit-whey", quantity: 1, unit: "qt" } },
    timeSteps: { create: [{ sortOrder: 0, label: "Brine", kind: "WAITING", minutes: 5760 }, { sortOrder: 1, label: "Braise", kind: "HANDS_ON", minutes: 180 }] } } });
  const lines = (orders) => ({ create: [{ recipeId: "kit-braise", menuTitle: "Pork Supper", section: "Mains", portionQty: 1, portionUnit: "lb", menuPrice: 20, expectedOrders: orders }, { recipeId: "kit-ricotta", menuTitle: "Ricotta Toast", section: "Snacks", sortOrder: 1, portionQty: 0.1, portionUnit: "lb", menuPrice: 9, expectedOrders: 40 }] });
  for (const [id, name, days] of [["kit-one", "Kitchen Supper", 4], ["kit-two", "Kitchen Brunch", 90]]) await db.customMenu.create({ data: { id, name, date: at(days), status: "CONFIRMED", style: "A_LA_CARTE", targetFcp: 25, items: lines(10) } });

  const page = await open("manager");
  await page.goto(`${base}/production?event=custom-menu:kit-one`);
  await page.getByRole("heading", { name: "Prep for Kitchen Supper", exact: true }).waitFor();
  const timeline = page.getByRole("region", { name: "Prep timeline" }), panel = page.getByRole("complementary", { name: "Chosen prep" });
  const row = (name) => timeline.getByRole("row").filter({ has: page.getByRole("button", { name, exact: true }) });
  await page.getByText("No service time set.", { exact: true }).waitFor();
  assert.equal(await timeline.locator(".prep-bar").count(), 0, "nothing is drawn until someone says when food goes out");
  await page.getByLabel("Food goes out at", { exact: true }).fill("17:00"); await page.getByRole("form", { name: "Service time" }).getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(/ at 5 pm\. 0 of 2 done\./).waitFor();
  // 4 days of brine and 3 hours of work before 5 pm in four days: it had to start at 2 pm today.
  await row("Kitchen Braise").locator(".prep-bar").first().waitFor(); assert.equal(await row("Kitchen Braise").locator(".prep-bar").count(), 2);
  await panel.getByText(/(Start|Should have started) by 2 pm today/).waitFor();
  await panel.getByRole("definition").filter({ hasText: "Kitchen Milk" }).waitFor(); assert.match(await panel.getByLabel("Amounts").innerText(), /5 qt\s+Kitchen Milk/);
  assert.match(await panel.getByLabel("Amounts").innerText(), /10 qt\s+Kitchen Whey, left over from Kitchen Ricotta/);

  // Whey: one batch of ricotta leaves 6 qt, and the braise needs 10.
  const whey = page.getByRole("region", { name: "By-products needed" }).getByRole("row").filter({ hasText: "Kitchen Whey" });
  assert.match(await whey.innerText(), /6 qt\s+10 qt\s+4 qt\s+Kitchen Braise/);

  // No time is said in words. Times in the method are only offered.
  await row("Kitchen Ricotta").getByText("No time set", { exact: true }).waitFor(); assert.equal(await db.recipeTimeStep.count({ where: { recipeId: "kit-ricotta" } }), 0);
  await row("Kitchen Ricotta").getByRole("button").click(); await panel.getByRole("heading", { name: "Kitchen Ricotta", exact: true }).waitFor(); await panel.getByText("Nobody has set how long this takes.", { exact: true }).waitFor();
  await panel.getByRole("button", { name: "Check times from the method", exact: true }).click(); await panel.getByText(/Check each one before you save/).waitFor();
  assert.deepEqual(await panel.getByLabel("Minutes", { exact: true }).evaluateAll((all) => all.map((input) => input.value)), ["25", "0"]); assert.deepEqual(await panel.getByLabel("Hours", { exact: true }).evaluateAll((all) => all.map((input) => input.value)), ["0", "2"]);
  assert.equal(await db.recipeTimeStep.count({ where: { recipeId: "kit-ricotta" } }), 0, "offering a time saves nothing");
  await panel.getByLabel("Minutes", { exact: true }).first().fill("30"); await panel.getByRole("button", { name: "Save times", exact: true }).click();
  await panel.getByRole("button", { name: "Change times", exact: true }).waitFor(); assert.deepEqual((await db.recipeTimeStep.findMany({ where: { recipeId: "kit-ricotta" }, orderBy: { sortOrder: "asc" } })).map((step) => step.minutes), [30, 120]);
  await panel.getByRole("button", { name: "Change times", exact: true }).click(); await panel.getByRole("button", { name: "Add a step", exact: true }).click(); await panel.getByLabel("Step", { exact: true }).last().fill("Chill"); await panel.getByRole("button", { name: "Save times", exact: true }).click();
  await panel.getByRole("alert").getByText("Give each step a time.", { exact: true }).waitFor(); assert.equal(await panel.getByLabel("Step", { exact: true }).last().inputValue(), "Chill", "a refused save keeps the typing"); await panel.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.screenshot({ path: "/tmp/kitchen.png", fullPage: true });

  // Done belongs to one event and one recipe, and staff can mark it. They can't change times.
  const staff = await open("staff"); await staff.goto(`${base}/production?event=custom-menu:kit-one`);
  await staff.getByRole("checkbox", { name: "Kitchen Braise is done", exact: true }).check(); await staff.getByText(/ 1 of 2 done\./).waitFor();
  assert.deepEqual(await db.eventPrepDone.findMany({ where: { recipeId: "kit-braise" }, select: { eventKey: true } }), [{ eventKey: "custom-menu:kit-one" }]);
  assert.equal(await staff.getByRole("button", { name: /times/ }).count(), 0); assert.equal(await staff.getByLabel("Food goes out at", { exact: true }).count(), 0);
  await staff.goto(`${base}/production?event=custom-menu:kit-two`); await staff.getByText(/ 0 of 2 done\./).waitFor();
  await staff.goto(`${base}/production?event=custom-menu:kit-one&recipe=kit-braise`); await staff.getByRole("complementary", { name: "Chosen prep" }).getByRole("button", { name: "Mark as not done", exact: true }).click(); await staff.getByText(/ 0 of 2 done\./).waitFor();
  assert.equal(await db.eventPrepDone.count({ where: { recipeId: "kit-braise" } }), 0);

  // The list prints without the bars or the panel, with the starts in words.
  await page.reload(); await page.emulateMedia({ media: "print" });
  assert.equal(await panel.isVisible(), false); assert.equal(await timeline.locator(".prep-bars").first().isVisible(), false); assert.match(await row("Kitchen Braise").innerText(), /by 2 pm today, 4 days 3 hours/); await page.emulateMedia({ media: null });

  // The work sheets and shopping are one click away.
  await page.getByRole("navigation", { name: "Kitchen views" }).getByRole("link", { name: "Event work and shopping", exact: true }).click(); await page.getByRole("heading", { name: "Event work and shopping", exact: true }).waitFor(); await page.getByRole("article", { name: "Work for Kitchen Supper" }).waitFor();

  // Today: this event leads if it's the next confirmed one here. Other suites may have booked something sooner.
  await page.goto(base); const lead = await page.locator("h1").innerText();
  if (lead.startsWith("Kitchen Supper")) {
    assert.equal(lead, "Kitchen Supper is in 4 days"); const todo = page.locator("main section").filter({ has: page.getByRole("heading", { name: /^Before / }) });
    await todo.getByRole("link", { name: /^See prep: Start Kitchen Braise (now|by 2 pm)$/ }).click(); await panel.getByRole("heading", { name: "Kitchen Braise", exact: true }).waitFor();
  } else console.log(`Today leads with another suite's event: ${lead}`);

  const phone = await open("staff", { width: 390, height: 844 }); await phone.goto(`${base}/production?event=custom-menu:kit-one`); await phone.getByRole("heading", { name: "Prep for Kitchen Supper", exact: true }).waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "the phone page doesn't scroll sideways");
  assert.deepEqual(errors, []); console.log("Prep timeline, service time, confirmed times, prep done, by-products, printing and roles passed.");
} finally {
  await db.customMenu.deleteMany({ where: { id: { startsWith: "kit-" } } }); await db.recipe.deleteMany({ where: { id: "kit-braise" } }); await db.recipe.deleteMany({ where: { id: "kit-ricotta" } }); await db.item.deleteMany({ where: { id: "kit-milk" } });
  await db.$disconnect(); await browser.close();
}
