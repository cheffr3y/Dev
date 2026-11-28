import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 3.1: an empty recipe (the audit's "Cheese Curds") reads Incomplete, never $0.00 or "Current prices".
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const name = `Empty curds ${Date.now()}`;
let id;
try {
  id = (await db.recipe.create({ data: { name, prodCode: `Z${String(Date.now()).slice(-6)}`, yieldQty: 4, yieldUnit: "each", menuPrice: 9 } })).id;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  await page.goto(`${base}/recipes?q=${encodeURIComponent(name)}`);
  const row = page.getByRole("row").filter({ hasText: name });
  await row.getByText("Incomplete: no ingredients yet", { exact: true }).waitFor();
  const text = await row.innerText();
  assert.doesNotMatch(text, /\$0\.00/, "No zero cost for an empty recipe");
  assert.doesNotMatch(text, /Current prices/, "No green badge for an empty recipe");
  assert.doesNotMatch(text, /%/, "No food-cost % on an estimate");
  await page.goto(`${base}/recipes?q=${encodeURIComponent(name)}&preview=recipe:${id}`);
  const quick = await page.request.get(`${base}/api/workspace?kind=recipe&id=${id}`);
  const body = await quick.json();
  assert.equal(body.costComplete, false); assert.deepEqual(body.costBlockers, ["No ingredients yet"]);
  console.log("An empty recipe reads Incomplete in the list and quick-view; no $0.00, green badge or %.");
} finally {
  if (id) await db.recipe.delete({ where: { id } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
