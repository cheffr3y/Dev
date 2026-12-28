import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Confirmed custom menus: upcoming, then undated, then past; past ones are finished by hand, by managers only.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const stamp = Date.now(), ids = {};
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const day = (offset) => { const date = new Date(`${today}T00:00:00.000Z`); date.setUTCDate(date.getUTCDate() + offset); return date; };
const status = async (key) => (await db.customMenu.findUniqueOrThrow({ where: { id: ids[key] } })).status;
const signIn = async (email) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
try {
  for (const [key, date, state] of [["Older", day(-30), "CONFIRMED"], ["Yesterday", day(-1), "CONFIRMED"], ["Undated", null, "CONFIRMED"], ["Later", day(20), "CONFIRMED"], ["Tonight", day(0), "CONFIRMED"], ["Old draft", day(-5), "DRAFT"]]) {
    ids[key] = (await db.customMenu.create({ data: { name: `${key} ${stamp}`, date, status: state } })).id;
  }
  const admin = await signIn("admin@local.test");
  const confirmed = (page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Confirmed", exact: true }) });
  const listed = async () => (await confirmed(admin).getByRole("link", { name: new RegExp(` ${stamp}$`) }).allInnerTexts()).map((name) => name.replace(` ${stamp}`, ""));
  const finish = (page, key) => page.getByRole("button", { name: `Mark complete: ${key} ${stamp}`, exact: true });

  await admin.goto(`${base}/custom-menus`);
  assert.deepEqual(await listed(), ["Tonight", "Later", "Undated", "Yesterday", "Older"]);
  for (const key of ["Tonight", "Later", "Undated", "Old draft"]) assert.equal(await finish(admin, key).count(), 0, `${key} has no Mark complete`);
  assert.equal(await confirmed(admin).getByText("Past date", { exact: true }).count(), await admin.getByRole("button", { name: /^Mark complete: / }).count());
  assert.equal(await status("Yesterday"), "CONFIRMED", "opening the list changes nothing");
  await admin.screenshot({ path: "/tmp/custom-menu-list.png", fullPage: true });

  const staff = await signIn("staff@local.test");
  await staff.goto(`${base}/custom-menus`);
  await staff.getByRole("link", { name: `Older ${stamp}` }).waitFor();
  assert.equal(await staff.getByRole("button", { name: /^Mark complete/ }).count(), 0, "staff cannot finish a menu");

  await finish(admin, "Yesterday").click();
  await finish(admin, "Yesterday").waitFor({ state: "detached" });
  assert.deepEqual(await listed(), ["Tonight", "Later", "Undated", "Older"]);
  assert.equal(await status("Yesterday"), "COMPLETE");

  // Someone moves the event while this list is still open: the old button must not finish it.
  await db.customMenu.update({ where: { id: ids.Older }, data: { date: day(7) } });
  await finish(admin, "Older").click();
  await finish(admin, "Older").waitFor({ state: "detached" });
  assert.equal(await status("Older"), "CONFIRMED", "a rescheduled menu stays confirmed");
  assert.deepEqual(await listed(), ["Tonight", "Older", "Later", "Undated"]);
  console.log("Custom menu list: upcoming, undated, then past; Mark complete is manual, managers only, and ignores a rescheduled menu.");
} finally {
  await db.customMenu.deleteMany({ where: { id: { in: Object.values(ids) } } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
