import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// A demoted or removed user must lose access on their next request, not when
// their login cookie expires (roadmap 1.2).
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const email = `revoked-${Date.now()}@local.test`;
let original;
const extra = [];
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
  await page.getByRole("button", { name: "Your account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Venues & Rooms", exact: true }).count(), 0, "The account menu reflects the current role");
  const action = await page.request.post(`${base}/api/operating-calendar`, { data: {} });
  assert.equal(action.status(), 403, "Manager APIs refuse the demoted account");
  console.log("Demoted admin lost admin pages, menu entry and manager APIs on the next request.");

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

  // Deactivation (roadmap 1.4): someone with prep history can't be deleted, but an admin
  // can deactivate them from the Users page; they are signed out and cannot sign back in.
  const venue = await db.venue.create({ data: { name: "Revocation Kitchen", code: `REV${Date.now() % 100000}` } });
  const cook = await db.user.create({ data: { name: "Revocation Cook", email: `cook-${email}`, role: "STAFF", passwordHash: await hash("local-smoke-only", 10) } });
  extra.push({ user: cook.id, venue: venue.id });
  await db.prepOrder.create({ data: { submittedByUserId: cook.id, destinationVenueId: venue.id, forDate: new Date("2027-01-04T00:00:00Z") } });
  const cookPage = await login(`cook-${email}`);
  const admin = await login("admin@local.test");
  const confirms = [];
  admin.on("dialog", dialog => { confirms.push(dialog.message()); void dialog.accept(); });
  await admin.goto(`${base}/admin/users`);
  const row = admin.getByRole("row").filter({ hasText: `cook-${email}` });
  await row.getByRole("button", { name: "Delete", exact: true }).click();
  await admin.getByRole("alert").filter({ hasText: "can't be deleted. Deactivate them instead" }).waitFor();
  assert.ok(await db.user.findUnique({ where: { id: cook.id } }), "A person with history is never deleted");
  await row.getByRole("button", { name: "Deactivate", exact: true }).click();
  await admin.getByRole("status").filter({ hasText: "is deactivated and can no longer sign in" }).waitFor();
  await row.getByText("Deactivated", { exact: true }).waitFor();
  assert.equal(confirms.length, 2, "Delete and Deactivate both ask first");
  assert.equal(await db.prepOrder.count({ where: { submittedByUserId: cook.id } }), 1, "History stays attached");
  await cookPage.goto(`${base}/recipes`);
  await cookPage.waitForURL(`${base}/login`);
  await cookPage.getByLabel("Email", { exact: true }).fill(`cook-${email}`);
  await cookPage.getByLabel("Password", { exact: true }).fill("local-smoke-only");
  await cookPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await cookPage.waitForTimeout(1000);
  assert.equal(new URL(cookPage.url()).pathname, "/login", "A deactivated account cannot sign in");
  await row.getByRole("button", { name: "Reactivate", exact: true }).click();
  await admin.getByRole("status").filter({ hasText: "can sign in again" }).waitFor();
  await (await login(`cook-${email}`)).waitForURL(`${base}/`);
  console.log("Deactivation asks first, keeps history, signs the person out, blocks sign-in, and can be undone; delete explains itself.");
} finally {
  if (original) await db.user.delete({ where: { id: original } }).catch(() => {});
  for (const { user, venue } of extra) { await db.prepOrder.deleteMany({ where: { submittedByUserId: user } }).catch(() => {}); await db.user.delete({ where: { id: user } }).catch(() => {}); await db.venue.delete({ where: { id: venue } }).catch(() => {}); }
  await browser.close(); await db.$disconnect();
}
