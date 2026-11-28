import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// A demoted or removed user must lose access on their next request, not when
// their login cookie expires (roadmap 1.2).
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const email = `revoked-${Date.now()}@local.test`;
let original;
async function login(address) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByLabel("Password", { exact: true }).fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);
  return page;
}
try {
  // Demotion: an admin cookie stops opening admin pages as soon as the role changes.
  const user = await db.user.create({ data: { name: "Revocation Admin", email, role: "ADMIN", passwordHash: await hash("local-smoke-only", 10) } });
  original = user.id;
  const page = await login(email);
  await page.goto(`${base}/admin/users`);
  assert.equal(new URL(page.url()).pathname, "/admin/users");
  await db.user.update({ where: { id: user.id }, data: { role: "STAFF" } });
  await page.goto(`${base}/admin/users`);
  assert.equal(new URL(page.url()).pathname, "/", "A demoted admin is sent away from admin pages immediately");
  assert.equal(await page.getByRole("link", { name: "Admin", exact: true }).count(), 0, "The sidebar reflects the current role");
  const action = await page.request.post(`${base}/api/operating-calendar`, { data: {} });
  assert.equal(action.status(), 403, "Manager APIs refuse the demoted account");
  console.log("Demoted admin lost admin pages, sidebar entry and manager APIs on the next request.");

  // Removal: a deleted account's cookie is cleared and the person lands on login, with no redirect loop.
  await db.user.delete({ where: { id: user.id } });
  original = null;
  await page.goto(`${base}/`);
  await page.waitForURL(`${base}/login`);
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await page.goto(`${base}/recipes`);
  assert.equal(new URL(page.url()).pathname, "/login", "The removed account stays signed out");
  const api = await page.request.patch(`${base}/api/workspace`, { data: {} });
  assert.equal(api.status(), 401, "APIs treat the removed account as signed out");
  console.log("Removed account was signed out cleanly and cannot reach pages or APIs.");
} finally {
  if (original) await db.user.delete({ where: { id: original } }).catch(() => {});
  await browser.close(); await db.$disconnect();
}
