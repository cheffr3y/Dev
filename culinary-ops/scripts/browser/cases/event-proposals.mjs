import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Event proposals (Jeff, 2026-12-01): the leadership decision pack. A manager starts one, fills the
// run of show with rooms, revenue and costs (food from a linked custom menu), sees live totals,
// saves, prints it, and puts it on the calendar. A stale tab can't overwrite; staff read only.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser(), errors = [];
const stamp = Date.now(), title = `Proposal supper ${stamp}`;
let proposalId, menu, eventId, supper, supperProposalId, packMenu; const items = [], recipes = [];
async function pdfPages(data) {
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0 }), doc = await task.promise, pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(t => t.str).join(" ").replace(/\s+/g, " "));
  await task.destroy();
  return pages;
}
async function login(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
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
  await page.getByRole("button", { name: "New proposal", exact: true }).click();
  await page.getByLabel("Event name").fill(title);
  await page.getByLabel("Date").fill("2027-02-13");
  await page.getByLabel("Property").selectOption(station.id);
  await page.getByRole("button", { name: "Start proposal" }).click();
  await page.waitForURL(/\/proposals\/[^/]+$/);
  proposalId = new URL(page.url()).pathname.split("/").at(-1);
  const rail = page.locator('aside[aria-label="Proposal numbers"]');
  await rail.getByText("Attach the menu.", { exact: true }).waitFor(); // opens on the chef's short proposal
  const fullPack = p => p.getByRole("button", { name: "Full decision pack", exact: true }).click();
  await fullPack(page);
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
  await page.locator("#costs").getByLabel("Food: linked custom menu").selectOption(menu.id);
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
  await fullPack(other);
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

  // The chef's path: a ticketed custom menu becomes a proposal with its menu, guests, price and margins.
  const dish = async (name, cost) => {
    const item = await db.item.create({ data: { name: `${name} base ${stamp}`, unit: "each", unitCost: cost, priceUpdatedAt: new Date(), allergenReviewedAt: new Date(), category: "Dry goods" } }); items.push(item.id);
    const r = await db.recipe.create({ data: { name: `${name} ${stamp}`, prodCode: `P${items.length}${String(stamp).slice(-6)}`, yieldQty: 1, yieldUnit: "each", items: { create: { itemId: item.id, quantity: 1, unit: "each" } } } }); recipes.push(r.id);
    return { recipeId: r.id, menuTitle: name, portionQty: 1, portionUnit: "each" };
  };
  supper = await db.customMenu.create({ data: { name: `Supper club ${stamp}`, style: "TICKETED", guestCount: 60, date: new Date("2027-02-14"), venueId: station.id, items: { create: [
    { ...await dish("Relish tray", 2), section: "For the table", sortOrder: 1 },
    { ...await dish("Roast chicken", 5), section: "Entrees", role: "CHOICE", sortOrder: 2 }, { ...await dish("Filet", 14), section: "Entrees", role: "CHOICE", sortOrder: 3, menuDescription: "Red wine jus" },
    { ...await dish("Torte", 2), section: "Desserts", role: "CHOICE", sortOrder: 4 }, { ...await dish("Sorbet", 1), section: "Desserts", role: "CHOICE", sortOrder: 5 },
    { ...await dish("Oysters", 6), section: "Extras", role: "EXTRA", menuPrice: 24, expectedOrders: 10, sortOrder: 6 },
  ] } } });
  await page.goto(`${base}/custom-menus/${supper.id}`);
  await page.getByRole("button", { name: "Propose this event", exact: true }).click();
  await page.waitForURL(/\/proposals\/[^/]+$/);
  supperProposalId = new URL(page.url()).pathname.split("/").at(-1);
  const menuCard = page.locator("#brief-menu");
  assert.equal(await menuCard.getByLabel("Guests").inputValue(), "60");
  await menuCard.getByRole("button", { name: "Use $60", exact: true }).click(); // $18 costliest ticket at 30%
  const filet = menuCard.getByRole("table", { name: "Entrees" }).getByRole("row").filter({ hasText: "Filet" });
  assert.match(await filet.innerText(), /\$14\.00\s+\$18\.00\s+30\.0%\s+\$42\.00/);
  await menuCard.getByText("$2,700", { exact: true }).waitFor(); // 60 × $42 + 10 oysters × $18
  await page.locator("#brief-event").getByLabel("What it is").fill("A ticketed Valentine's dinner with a choice of entree and dessert.");
  await page.locator("#brief-event").getByLabel("Proposed by").fill("Jeff, Chef");
  await page.locator("#brief-night").getByLabel("Kitchen plan").fill("Two seatings of 30, plated from the main line.");
  await rail.getByText("Ready to send", { exact: true }).waitFor();
  await rail.getByText(/Beverage COGS \(Beverage Director\)/).waitFor();
  await page.locator("#brief-costs tbody tr").nth(3).getByLabel("Amount").fill("250");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await fs.mkdir("/tmp/event-proposals-review", { recursive: true });
  await page.screenshot({ path: "/tmp/event-proposals-review/chef-proposal.png", fullPage: true });
  await page.getByRole("link", { name: "Print executive brief", exact: true }).click();
  await page.waitForURL(/\/brief$/);
  const moneyTable = page.getByRole("table", { name: "The money" });
  assert.match(await moneyTable.getByRole("row").filter({ hasText: "Beverage COGS" }).innerText(), /To come · Beverage Director/);
  assert.match(await moneyTable.locator("tfoot").innerText(), /Left before the costs still to come\s+\$2,450\.00/);
  await page.getByText("This is not a final profit.", { exact: true }).waitFor();
  await page.screenshot({ path: "/tmp/event-proposals-review/brief.png", fullPage: true });
  await page.pdf({ path: "/tmp/event-proposals-review/brief.pdf", format: "Letter" });
  await page.goto(`${base}/proposals/${supperProposalId}/packet`);
  await page.getByRole("heading", { name: /Menu & margins/ }).waitFor();
  assert.match(await page.getByRole("table", { name: "Costs" }).getByRole("row").filter({ hasText: "Beverage COGS" }).innerText(), /To come/);

  // Printed layout, at the size of a real ticketed dinner: every section on one page, no page holding
  // only a leftover line, and the document reference with a page number at the foot of every page.
  const long = "Coordinated with the kitchen and front of house, table by table, before the concert.";
  packMenu = await db.customMenu.create({ data: { name: `Pack menu ${stamp}`, style: "TICKETED", guestCount: 60, venueId: station.id, items: { create: [
    ...await Promise.all([["Tray", "Starter"], ["Rolls", "Starter"], ["Wedge", "Mains"], ["Potatoes", "Sides"], ["Beans", "Sides"]].map(async ([name, section], i) => ({ ...await dish(name, 1), section, sortOrder: i, menuDescription: long }))),
    ...await Promise.all(["Rib", "Shrimp", "Chicken", "Mushroom"].map(async (name, i) => ({ ...await dish(name, 9), section: "Mains", role: "CHOICE", sortOrder: 10 + i, menuDescription: long }))),
    ...await Promise.all(["Cocktail", "Lobster"].map(async (name, i) => ({ ...await dish(name, 9), section: "Extras", role: "EXTRA", menuPrice: 30, sortOrder: 20 + i, menuDescription: long }))),
  ] } } });
  const rows = (n, row) => Array.from({ length: n }, (_, i) => ({ id: `row-${i}`, ...row(i) }));
  const pack = await db.eventProposal.create({ data: { title: `The "Big" <Night> ${stamp}`, date: new Date("2027-02-13"), venueId: station.id, customMenuId: packMenu.id, plan: {
    version: 1, eventCode: "PACK", headcount: 60, headcountNote: "60 dinner guests, one seating", summary: long.repeat(4), objectives: long.repeat(4), repeatNotes: long.repeat(4), dietary: long.repeat(4), seating: long.repeat(4), kitchenPlan: long.repeat(6), weatherPlan: long, fringePct: 20, maxExposure: 0,
    synergy: rows(6, i => ({ facility: `Facility ${i}`, role: long, disruption: "Minimal anticipated", secondary: "Beverage sales" })),
    segments: rows(8, i => ({ start: `${15 + (i >> 1)}:00`, end: `${15 + (i >> 1)}:30`, title: `Segment ${i}`, notes: long, roomId: zimmerman.id, audience: "Ticketed guests", guests: 60 })),
    revenue: rows(4, i => ({ label: `Stream ${i}`, units: 60, rate: i ? 5 : 75, guaranteed: i < 3 })),
    expenses: rows(5, i => ({ label: `Expense ${i}`, basis: long, owner: "Finance", amount: i ? 100 : null })),
    staff: rows(12, i => ({ unit: `Team ${i}`, lead: "Lead", headcount: 1, hours: 8, rate: 19 })),
    milestones: rows(5, i => ({ daysOut: 40 - i * 7, title: `Checkpoint ${i}`, detail: long, ticketTarget: 10 })),
    risks: rows(5, i => ({ risk: `Risk ${i}`, mitigation: long, owner: "Finance", trigger: "Below break-even" })),
    signoffs: [1, 2].flatMap(gate => rows(4, i => ({ gate, role: `Role ${gate}.${i}` }))),
  } } });
  await page.goto(`${base}/proposals/${pack.id}/packet`);
  await page.getByRole("heading", { name: /Menu & margins/ }).waitFor();
  assert.equal(await page.getByText("60 dinner guests, one seating", { exact: false }).count(), 1, "the headcount note prints once, under the title");
  const pages = await pdfPages(await page.pdf({ path: "/tmp/event-proposals-review/pack.pdf", preferCSSPageSize: true, printBackground: true }));
  const together = (...texts) => assert.ok(pages.some(p => texts.every(t => p.includes(t))), `on one page: ${texts.join(" + ")}`);
  assert.equal(pages.length, 8);
  pages.forEach((p, i) => assert.ok(p.includes(`FHG-DOC-2027-STA-PACK · The "Big" <Night> ${stamp}`) && p.includes(`Page ${i + 1} / 8`), `page ${i + 1} carries the reference and its number`));
  together("Run of show", "Segment 0", "Segment 7", "Dietary & ADA");
  together("Projected gross", "Net event contribution", "Break-even:", "Downside", "Upside", "Maximum money at risk");
  together("Menu & margins", "Tray", "Mushroom", "Prepaid extras", "Lobster");
  together("Staffing & accountability", "Team 0", "Team 11", "incl. 20% fringe");

  await page.goto(`${base}/proposals`);
  await page.getByText(/^Projected gross \$3,600, /).waitFor(); // the list renders once a proposal has revenue
  await page.goto(`${base}/custom-menus/${supper.id}`);
  await page.getByRole("button", { name: "Propose this event", exact: true }).click();
  await page.waitForURL(`${base}/proposals/${supperProposalId}`); // opens the same one, no duplicate

  // Staff can read, not edit.
  const staff = await login("staff");
  await staff.goto(`${base}/proposals/${proposalId}`);
  await staff.getByRole("heading", { name: title }).waitFor();
  assert.equal(await staff.getByRole("button", { name: "Save", exact: true }).count(), 0);
  await fullPack(staff);
  assert.ok(await staff.locator("#summary").getByLabel("Target paid guests").isDisabled());
  assert.deepEqual(errors, []);
  console.log("Proposal: created, run of show with rooms, live totals with menu food cost, saved, stale tab refused, printed, put on the calendar; a ticketed menu proposes itself and prints an executive brief with costs still to come; the pack prints whole sections with a reference and page number on every page; staff read-only.");
} finally {
  if (proposalId) await db.eventProposal.deleteMany({ where: { id: proposalId } });
  if (eventId) await db.event.deleteMany({ where: { id: eventId } });
  if (packMenu) { await db.eventProposal.deleteMany({ where: { customMenuId: packMenu.id } }); await db.customMenu.deleteMany({ where: { id: packMenu.id } }); }
  if (supper) { await db.eventProposal.deleteMany({ where: { customMenuId: supper.id } }); await db.customMenu.deleteMany({ where: { id: supper.id } }); }
  await db.recipe.deleteMany({ where: { id: { in: recipes } } }); await db.item.deleteMany({ where: { id: { in: items } } });
  if (menu) await db.customMenu.deleteMany({ where: { id: menu.id } });
  await browser.close();
  await db.$disconnect();
}
