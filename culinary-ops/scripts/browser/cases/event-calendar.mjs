import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 4.4 + 4.3: an Event is a calendar entry linked to a Banquet or Custom Menu, and a dated
// Custom Menu feeds Production's purchasing list.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser(), errors = [];
const stamp = Date.now(), day = "2027-04-10", date = new Date(`${day}T00:00:00Z`);
let venue, banquet, event, recipe, customMenuId, past, festival;
async function login(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(`${role}@local.test`); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
}
async function until(check, message) { for (let i = 0; i < 50; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error(message); }
try {
  venue = await db.venue.findFirstOrThrow({ where: { standardKey: { not: null } }, orderBy: { name: "asc" } });
  banquet = await db.banquet.create({ data: { name: `Calendar banquet ${stamp}`, venueId: venue.id, date, guestCount: 60 } });
  event = await db.event.create({ data: { name: `Calendar gala ${stamp}`, venueId: venue.id, date, guestCount: 80, notes: "Arrive by 4pm" } });
  recipe = await db.recipe.findFirstOrThrow({ where: { yieldQty: { gt: 0 }, items: { some: {} } }, orderBy: { name: "asc" } });

  const page = await login("manager");
  await page.goto(`${base}/events/${event.id}`);
  const menu = page.getByRole("region", { name: "Linked menu" }).or(page.locator('[aria-label="Linked menu"]')).first();
  await menu.getByText(/^No menu linked\./).waitFor();
  assert.equal(await page.getByRole("button", { name: /Add dish/i }).count(), 0, "events no longer hold their own dishes");

  // Link the banquet: the event shows it, and flags the headcount that disagrees.
  await menu.getByLabel("Linked menu", { exact: true }).selectOption(`banquet:${banquet.id}`);
  await menu.getByRole("button", { name: "Save link", exact: true }).click();
  await until(async () => (await db.event.findUniqueOrThrow({ where: { id: event.id } })).banquetId === banquet.id, "banquet link did not save");
  await menu.getByRole("link", { name: banquet.name, exact: true }).waitFor();
  await menu.getByText("This event says 80 guests; the banquet says 60. Update whichever is out of date.", { exact: true }).waitFor();

  // Unlink, then start a custom menu from the event.
  await menu.getByLabel("Linked menu", { exact: true }).selectOption("");
  await menu.getByRole("button", { name: "Save link", exact: true }).click();
  await until(async () => (await db.event.findUniqueOrThrow({ where: { id: event.id } })).banquetId === null, "unlink did not save");
  await menu.getByRole("button", { name: "Start a custom menu for this event →", exact: true }).click();
  await page.waitForURL(/\/custom-menus\/[^/?#]+$/);
  customMenuId = new URL(page.url()).pathname.split("/").at(-1);
  const linked = await db.event.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(linked.customMenuId, customMenuId); assert.equal(linked.banquetId, null);
  const created = await db.customMenu.findUniqueOrThrow({ where: { id: customMenuId } });
  assert.equal(created.name, event.name); assert.equal(created.date?.toISOString(), date.toISOString());
  assert.equal(created.venueId, venue.id); assert.equal(created.guestCount, 80);

  // Roadmap 4.3: once it has a dish, the custom menu shows up in Production for its date.
  await db.customMenuItem.create({ data: { customMenuId, recipeId: recipe.id, totalQty: recipe.yieldQty * 2, totalUnit: recipe.yieldUnit } });
  await page.goto(`${base}/production?from=${day}&to=${day}`);
  const source = page.locator("label").filter({ hasText: event.name });
  await source.getByText(/· Custom Menu · 2027-04-10 ·/).waitFor();
  await source.locator('input[name="source"]').check();
  await page.getByRole("button", { name: "Combine selected shopping lists", exact: true }).click();
  await page.waitForURL(/view=shopping/);
  assert.equal(await page.getByText(/Recipe link or production quantity is missing/).count(), 0);

  // The Events list says what each event links to.
  await page.goto(`${base}/events`);
  await page.getByText(`Custom menu: ${event.name}`, { exact: false }).first().waitFor();

  // Jeff, 2026-11-29: the banquet edit form shows essentials only; saving keeps the hidden BEO details.
  await db.banquet.update({ where: { id: banquet.id }, data: { contactName: "Pat Planner", salesManager: "Sam Sales", areas: "Opitz Hall" } });
  await page.goto(`${base}/banquets/${banquet.id}`);
  const editForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Save changes", exact: true }) });
  assert.equal(await editForm.getByLabel("Contact name").count(), 0, "contact fields are no longer on the form");
  await editForm.getByLabel("Guests").fill("64");
  await editForm.getByRole("button", { name: "Save changes", exact: true }).click();
  await until(async () => (await db.banquet.findUniqueOrThrow({ where: { id: banquet.id } })).guestCount === 64, "guest count did not save");
  const kept = await db.banquet.findUniqueOrThrow({ where: { id: banquet.id } });
  assert.deepEqual([kept.contactName, kept.salesManager, kept.areas], ["Pat Planner", "Sam Sales", "Opitz Hall"], "saving keeps fields the form no longer shows");

  // Past banquets fold away until opened.
  past = await db.banquet.create({ data: { name: `Calendar past banquet ${stamp}`, venueId: venue.id, date: new Date("2026-01-05T00:00:00Z") } });
  await page.goto(`${base}/banquets`);
  const pastName = page.getByText(past.name, { exact: true });
  assert.equal(await pastName.isVisible(), false, "past banquets start folded");
  await page.getByText(/^Past banquets \(\d+\)$/).click();
  await pastName.waitFor();

  // Roadmap 5.3: one page header: context line, one primary action, the rest under "More".
  await page.goto(`${base}/events/${event.id}`);
  assert.match(await page.getByLabel("Context", { exact: true }).innerText(), new RegExp(`${venue.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · .*2027 · Planned`));
  await page.getByRole("link", { name: "Open custom menu →", exact: true }).waitFor();
  await page.getByLabel("More actions", { exact: true }).click();
  assert.match(await page.getByRole("link", { name: "Print packet", exact: true }).first().getAttribute("href"), /\/custom-menus\/.+\/packet$/);

  // Roadmap 4.8: festivals have four tabs, and Overview leads with what is still missing.
  festival = await db.festival.create({ data: { name: `Calendar festival ${stamp}`, date, venueId: venue.id, expectedAttendance: 0, captureRate: 0.2 } });
  await page.goto(`${base}/festivals/${festival.id}`);
  const sections = page.getByRole("navigation", { name: "Festival sections", exact: true });
  assert.deepEqual(await sections.getByRole("link").allTextContents(), ["Overview", "Menu & forecast", "Accounting & proposal", "Print"]);
  const todo = page.locator('[aria-label="Still to fill in"]');
  await todo.getByText("Set the expected attendance.", { exact: true }).waitFor();
  await todo.getByText("Add the food items and their prices.", { exact: true }).waitFor();
  assert.equal(await todo.getByText("Set the capture rate", { exact: false }).count(), 0, "a filled-in assumption is not listed");
  await page.getByText("Food cost estimate", { exact: true }).waitFor();
  await sections.getByRole("link", { name: "Print", exact: true }).click();
  await page.waitForURL(/\/packet$/);
  const printPages = page.getByRole("navigation", { name: "Print pages", exact: true });
  assert.deepEqual(await printPages.getByRole("link").allTextContents(), ["Print packet", "Prep sheet", "Order guide", "Recipe guide"]);
  await printPages.getByRole("link", { name: "Prep sheet", exact: true }).click();
  await page.waitForURL(/\/prep-sheet$/);
  // Roadmap 5.7: festival printouts use the shared print controls.
  await page.getByRole("region", { name: "Print controls", exact: true }).getByRole("button", { name: "Print prep sheet", exact: true }).waitFor();
  assert.equal(await sections.locator('[aria-current="page"]').textContent(), "Print");

  // Staff can read an event but not change its link.
  const staff = await login("staff");
  await staff.goto(`${base}/events/${event.id}`);
  await staff.getByRole("link", { name: event.name, exact: true }).first().waitFor();
  assert.equal(await staff.getByRole("button", { name: "Save link", exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("Event links to a banquet (with headcount check), unlinks, starts a linked custom menu; the custom menu feeds Production; staff read-only.");
} finally {
  if (event) await db.event.deleteMany({ where: { id: event.id } });
  if (customMenuId) await db.customMenu.deleteMany({ where: { id: customMenuId } });
  if (banquet) await db.banquet.deleteMany({ where: { id: banquet.id } });
  if (past) await db.banquet.deleteMany({ where: { id: past.id } });
  if (festival) await db.festival.deleteMany({ where: { id: festival.id } });
  await browser.close(); await db.$disconnect();
}
