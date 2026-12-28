import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 2.1: the "Default venue" picker sets the venue on Schedule, Monthly Tracker and new records, never on Today.
const base = browserBaseUrl(), browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill("manager@local.test");
  await page.getByLabel("Password", { exact: true }).fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);

  const picker = page.getByLabel("Default venue", { exact: true });
  const options = await picker.locator("option").evaluateAll(list => list.map(option => ({ id: option.value, label: option.textContent })));
  assert.ok(options.length >= 2, "Several venues are offered");
  const current = await picker.inputValue();
  const target = options.find(option => option.id !== current);
  const name = target.label.split(" › ").at(-1);
  const contents = async () => (await page.locator("main").innerText()).trim();
  const before = await contents();
  await picker.selectOption(target.id);
  // Today shows every venue (Jeff, 2026-11-29); the choice is saved and other pages follow it.
  await page.waitForFunction(id => document.querySelector('select[aria-label="Default venue"]')?.value === id && !document.querySelector('select[aria-label="Default venue"]')?.disabled, target.id);
  await page.getByText("All venues", { exact: true }).waitFor();
  assert.equal(await contents(), before, "Changing the default venue leaves Today the same");
  console.log(`Picker switched to ${name}; Today still shows all venues.`);
  const output = "/tmp/venue-switcher-review"; await mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/desktop.png` });

  await page.goto(`${base}/schedule/cooks`);
  assert.equal(await page.getByLabel("Default venue", { exact: true }).inputValue(), target.id, "The choice follows you to other pages");
  await page.getByText(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · \\d+ active cook`)).waitFor();
  await page.goto(`${base}/schedule`);
  await page.locator("main header").getByText(name, { exact: true }).waitFor(); // the week names its venue
  await page.reload();
  assert.equal(await page.getByLabel("Default venue", { exact: true }).inputValue(), target.id, "The choice survives a reload");
  console.log("Schedule follows the chosen venue, and the choice persists.");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/`);
  await page.getByLabel("Default venue", { exact: true }).waitFor();
  const overflow = await page.evaluate(() => [...document.querySelectorAll("body *")].filter(element => element.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map(element => `${element.tagName.toLowerCase()}[${String(element.getAttribute("aria-label") ?? element.className).slice(0, 40)}] right=${Math.round(element.getBoundingClientRect().right)}`));
  assert.deepEqual(overflow, [], "The header fits a phone without sideways scrolling");
  await page.screenshot({ path: `${output}/phone.png` });
  assert.deepEqual(errors, []);
  console.log("The switcher fits the phone header.");
} finally { await browser.close(); }
