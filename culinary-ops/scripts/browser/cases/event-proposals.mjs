import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Event proposals (Jeff, 2026-12-01): the leadership decision pack. A manager starts one, fills the
// run of show with rooms, revenue and costs (food from a linked Custom Menu), sees live totals,
// saves, prints it, and puts it on the calendar. A stale tab can't overwrite; staff read only.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser(), errors = [];
const stamp = Date.now(), title = `Proposal supper ${stamp}`;
let proposalId, menu, eventId;
async function login(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(`${role}@local.test`); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
}
try {
  const station = await db.venue.findFirstOrThrow({ where: { standardKey: "station" } });
  const zimmerman = await db.venue.findFirstOrThrow({ where: { standardKey: "zimmerman" } });
  const iceHouse = await db.venue.findFirstOrThrow({ where: { standardKey: "ice-house" } });
  const recipe = await db.recipe.findFirstOrThrow({ where: { yieldQty: { gt: 0 }, items: { some: {} } }, orderBy: { name: "asc" } });
  menu = await db.customMenu.create({ data: { name: `Proposal menu ${stamp}`, guestCount: 40, status: "DRAFT", items: { create: { recipeId: recipe.id, portionQty: 1, portionUnit: recipe.yieldUnit } } } });

  const page = await login("manager");
  await page.goto(`${base}/proposals`);
  await page.getByText("+ New proposal", { exact: true }).click();
  await page.getByLabel("Event name").fill(title);
  await page.getByLabel("Date").fill("2027-02-13");
  await page.getByLabel("Property").selectOption(station.id);
  await page.getByRole("button", { name: "Start proposal →" }).click();
  await page.waitForURL(/\/proposals\/[^/]+$/);
  proposalId = new URL(page.url()).pathname.split("/").at(-1);
  const rail = page.locator('aside[aria-label="Proposal numbers"]');
  await rail.getByText("Set the target headcount.", { exact: true }).waitFor();

  await page.locator("#summary").getByLabel("Target paid guests").fill("40");
  const dinner = page.locator("#show tbody tr").nth(2);
  await dinner.getByLabel("Title").fill("Dinner");
  await dinner.getByLabel("Start").fill("18:00");
  await dinner.getByLabel("Room", { exact: true }).selectOption(zimmerman.id);
  await dinner.getByLabel("Food from").selectOption(iceHouse.id);
  const tickets = page.locator("#revenue tbody tr").first();
  await tickets.getByLabel("Units").fill("40");
  await tickets.getByLabel("Price").fill("100");
  await page.locator("#costs tbody tr").nth(1).getByLabel("Amount").fill("500"); // flat: talent
  await page.locator("#costs").getByLabel("Food: linked Custom Menu").selectOption(menu.id);
  // Live: gross 40 × $100, pre-sold 100%; the food line comes from the menu.
  await rail.getByText("$4,000", { exact: true }).waitFor();
  await rail.getByText("100.0%", { exact: true }).waitFor();
  assert.equal(await rail.getByText("Set the target headcount.", { exact: true }).count(), 0, "a filled field leaves the to-do list");
  await page.locator("#costs").getByText(/^Food cost \(Proposal menu/).waitFor();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  const saved = await db.eventProposal.findUniqueOrThrow({ where: { id: proposalId } });
  assert.equal(saved.customMenuId, menu.id);
  assert.equal(saved.plan.headcount, 40);
  assert.equal(saved.plan.segments[2].roomId, zimmerman.id);

  // A second tab saves first; the stale tab is refused, not silently overwritten.
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator("#control").getByLabel("Department").fill("Culinary");
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await other.getByText("Saved", { exact: true }).waitFor();
  await page.locator("#control").getByLabel("Department").fill("Banquets");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(/changed in another tab/).waitFor();
  assert.equal((await db.eventProposal.findUniqueOrThrow({ where: { id: proposalId } })).plan.department, "Culinary");
  await other.close();

  // The printed decision pack carries the run of show with rooms and the totals.
  await page.goto(`${base}/proposals/${proposalId}/packet`);
  await page.getByRole("heading", { name: title }).waitFor();
  await page.getByRole("table", { name: "Run of show" }).getByText("Zimmerman (The Station)").waitFor();
  await page.getByRole("table", { name: "Run of show" }).getByText("Ice House (The Station)").waitFor();
  await page.getByText("FHG-DOC-2027-STA-CODE", { exact: false }).first().waitFor();
  await page.getByRole("region", { name: "Print controls", exact: true }).waitFor();

  // Put it on the calendar: one Event with the headcount, room and linked menu.
  await page.goto(`${base}/proposals/${proposalId}`);
  await page.getByRole("button", { name: "Put on the calendar", exact: true }).click();
  await page.waitForURL(/\/events\/[^/]+$/);
  eventId = new URL(page.url()).pathname.split("/").at(-1);
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId } });
  assert.deepEqual([event.name, event.guestCount, event.location, event.customMenuId, event.venueId], [title, 40, "Zimmerman", menu.id, station.id]);

  // Staff can read, not edit.
  const staff = await login("staff");
  await staff.goto(`${base}/proposals/${proposalId}`);
  await staff.getByRole("heading", { name: title }).waitFor();
  assert.equal(await staff.getByRole("button", { name: "Save", exact: true }).count(), 0);
  assert.ok(await staff.locator("#summary").getByLabel("Target paid guests").isDisabled());
  assert.deepEqual(errors, []);
  console.log("Proposal: created, run of show with rooms, live totals with menu food cost, saved, stale tab refused, printed, put on the calendar; staff read-only.");
} finally {
  if (proposalId) await db.eventProposal.deleteMany({ where: { id: proposalId } });
  if (eventId) await db.event.deleteMany({ where: { id: eventId } });
  if (menu) await db.customMenu.deleteMany({ where: { id: menu.id } });
  await browser.close();
  await db.$disconnect();
}
