import assert from "node:assert/strict";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 3.8: ⌘K jumps to any page and searches recipes/ingredients on the server.
const base = browserBaseUrl(), browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  const input = page.getByRole("combobox", { name: "Search actions, recipes & ingredients", exact: true });
  async function open() {
    for (let attempt = 0; ; attempt++) {
      await page.keyboard.press("Control+k");
      try { await input.waitFor({ timeout: 2000 }); break; } catch (error) { if (attempt >= 4) throw error; }
    }
  }

  await open();
  // The backdrop covers the whole window, sidebar included, and nothing sits above it.
  const covered = await page.evaluate(() => {
    const backdrop = document.querySelector('[role="dialog"][aria-label="Action center"]').parentElement, box = backdrop.getBoundingClientRect();
    return { box: [box.left, box.top, box.width, box.height], window: [0, 0, innerWidth, innerHeight],
      onTop: [[20, 20], [20, innerHeight - 20], [innerWidth - 20, innerHeight - 20]].every(([x, y]) => backdrop.contains(document.elementFromPoint(x, y))) };
  });
  assert.deepEqual(covered.box, covered.window); assert.ok(covered.onTop);
  await input.fill("invoices");
  await page.getByRole("group", { name: "Pages" }).getByRole("option", { name: /Invoices/ }).waitFor();
  console.log("Pages are searchable.");

  const searched = page.waitForResponse(response => response.url().includes("/api/search?") && response.ok());
  await input.fill("clipboard nested");
  await searched;
  await page.getByRole("group", { name: "Recipes" }).getByRole("option", { name: /Clipboard Nested Dish/ }).waitFor();
  console.log("Recipes come from the server search.");

  await input.fill("invoices");
  await page.getByRole("group", { name: "Pages" }).getByRole("option", { name: /Invoices/ }).click();
  await page.waitForURL(`${base}/invoices`);

  const anonymous = await (await browser.newContext()).request.get(`${base}/api/search?q=clipboard`, { maxRedirects: 0 });
  assert.ok([302, 303, 307, 401].includes(anonymous.status()), `Signed-out search is refused (got ${anonymous.status()})`);
  assert.deepEqual(errors, []);
  console.log("A page result navigates; signed-out search is refused.");
} finally { await browser.close(); }
