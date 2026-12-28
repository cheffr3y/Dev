import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// UX brief 2.1–2.3: one left edge and width, one create button per page opening a drawer, one set of controls.
const base = browserBaseUrl(), browser = await launchBrowser(), db = new PrismaClient(), out = "/tmp/page-frame-review", stamp = Date.now();
await mkdir(out, { recursive: true });
const errors = [], made = [];
async function login(role, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(`${role}@local.test`); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
}
const PAGES = ["/", "/production", "/smoking", "/schedule", "/recipes", "/specials", "/menus", "/to-go", "/custom-menus", "/banquets", "/events", "/proposals", "/festivals",
  "/invoices", "/items", "/cleanup", "/vendors", "/operating-calendar", "/venues", "/admin/users"];
const WIDE = ["/schedule", "/operating-calendar", "/items"];
const CREATE = [["/recipes", "New recipe", "manager"], ["/menus", "+ New Menu Rollout", "manager"], ["/to-go", "+ New HMR Rollout", "manager"], ["/custom-menus", "+ New Custom Menu", "manager"],
  ["/banquets", "+ New Banquet", "manager"], ["/events", "+ New Event", "manager"], ["/festivals", "+ New Festival", "manager"], ["/proposals", "+ New Proposal", "manager"],
  ["/items", "+ Add Ingredient", "manager"], ["/vendors", "+ Add Vendor", "manager"], ["/invoices", "+ Add Invoices", "manager-only"], ["/smoking", "+ Start Smoker Run", "staff"]];
try {
  const admin = await login("admin");
  for (const width of [1440, 1920]) {
    await admin.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await admin.goto(`${base}${path}`);
      const frame = await admin.evaluate(() => {
        const main = document.querySelector("main"), left = element => Math.round(element.getBoundingClientRect().left);
        // A page with a side panel runs edge to edge; its list lines up with everything else.
        const content = [...main.children].map(child => child.classList.contains("two-pane") ? child.querySelector(".two-pane-main > *") : child).filter(child => child.tagName !== "NAV" && child.getBoundingClientRect().width > 0);
        const tabs = document.querySelector(".section-tabs ul"), title = main.querySelector("h1, h2");
        return { panel: Boolean(main.querySelector(":scope > .two-pane")), edges: [title, tabs, ...content].filter(Boolean).map(left), width: Math.round(main.getBoundingClientRect().width), overflow: document.documentElement.scrollWidth > innerWidth,
          scrolling: [...main.querySelectorAll(".overflow-x-auto")].filter(box => box.scrollWidth > box.clientWidth + 1).length };
      });
      // The schedule's own title sits inside its card, so only its tabs and content are compared.
      const edges = path === "/schedule" ? frame.edges.slice(1) : frame.edges;
      assert.equal(new Set(edges).size, 1, `${path} at ${width}: title, tabs and content share a left edge (${edges})`);
      assert.ok(frame.panel || frame.width <= (WIDE.includes(path) ? 1600 : 1440), `${path} at ${width} is ${frame.width}px wide`);
      assert.equal(frame.overflow, false, `${path} at ${width} scrolls sideways`);
      if (frame.scrolling) console.log(`note: ${frame.scrolling} table(s) scroll sideways on ${path} at ${width}`);
      await admin.screenshot({ path: `${out}/${width}${path.replaceAll("/", "_")}.png` });
    }
  }
  console.log("Every page shares one left edge and width.");

  const manager = await login("manager"), staff = await login("staff");
  for (const [path, label, role] of CREATE) {
    await manager.goto(`${base}${path}`);
    const button = manager.locator(".workday-page-header").getByRole("button", { name: label, exact: true });
    await button.click();
    const drawer = manager.getByRole("dialog");
    await drawer.waitFor();
    assert.equal(await drawer.evaluate(element => element.contains(document.activeElement) && element.matches(":modal")), true, `${path}: focus moves into a modal drawer`);
    await manager.waitForTimeout(200); await manager.screenshot({ path: `${out}/drawer${path.replaceAll("/", "_")}.png` });
    await manager.keyboard.press("Escape"); await drawer.waitFor({ state: "hidden" });
    assert.equal(await button.evaluate(element => document.activeElement === element), true, `${path}: focus returns to ${label}`);
    if (role === "manager-only") continue;
    await staff.goto(`${base}${path}`); await staff.locator(".workday-page-header").waitFor();
    assert.equal(await staff.getByRole("button", { name: label, exact: true }).count(), role === "staff" ? 1 : 0, `${path}: ${label} for staff`);
  }
  console.log("One create button per page opens a drawer, keeps keyboard focus, and is hidden from people who can't create.");

  // Typed text survives a stray close; a form that stays on the page closes its drawer once saved.
  await manager.goto(`${base}/vendors`);
  const add = manager.getByRole("button", { name: "+ Add Vendor", exact: true }), drawer = manager.getByRole("dialog"), vendor = `Frame Vendor ${stamp}`;
  await add.click(); await drawer.getByLabel("Name", { exact: true }).fill(vendor);
  await manager.mouse.click(40, 400); await drawer.waitFor({ state: "hidden" });
  await add.click(); assert.equal(await drawer.getByLabel("Name", { exact: true }).inputValue(), vendor);
  made.push(vendor);
  await drawer.getByRole("button", { name: "Add vendor", exact: true }).click(); await drawer.waitFor({ state: "hidden" });
  await manager.getByRole("heading", { name: vendor, exact: true }).waitFor();
  // ⌘K over an open drawer closes it, so the palette is never trapped underneath.
  await add.click(); await drawer.waitFor(); await manager.keyboard.press("Control+k");
  await manager.getByRole("dialog", { name: "Action center", exact: true }).waitFor();
  assert.equal(await manager.locator("dialog[open]").count(), 0);
  console.log("Drawers keep typed text, close after saving, and give way to the search palette.");

  await staff.goto(base);
  for (const name of ["Upload invoice", "Paste a recipe", "New custom menu"]) assert.equal(await staff.locator("main").getByRole("link", { name, exact: true }).count(), 0);
  await manager.goto(base); await manager.getByRole("link", { name: "New custom menu", exact: true }).click();
  await manager.getByRole("dialog", { name: "New custom menu", exact: true }).waitFor();
  await manager.goto(base); await manager.getByRole("link", { name: "Upload invoice", exact: true }).click();
  await manager.getByRole("dialog", { name: "Add invoices", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Today's quick actions open the right drawer and are hidden from staff.");
} finally { await db.vendor.deleteMany({ where: { name: { in: made } } }); await db.$disconnect(); await browser.close(); }
