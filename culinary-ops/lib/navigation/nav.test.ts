import assert from "node:assert/strict";
import test from "node:test";
import { initials } from "./initials";
import { activePage, badgeText, navFor, urgentCount } from "./nav";

test("staff see no admin group or manager-only pages", () => {
  const staff = navFor("STAFF");
  assert.deepEqual(staff.map((group) => group.key), ["today", "events", "recipes", "kitchen", "ordering"]);
  assert.deepEqual(staff.find((group) => group.key === "ordering")!.pages.map((page) => page.label), ["Ingredients", "Cleanup", "Vendors"]);
  assert.deepEqual(staff.find((group) => group.key === "kitchen")!.pages.map((page) => page.label), ["Production", "Smoking", "Schedule"]);
});

test("managers see venues but not users; admins see both", () => {
  assert.deepEqual(navFor("MANAGER").find((group) => group.key === "admin")!.pages.map((page) => page.href), ["/venues"]);
  assert.deepEqual(navFor("ADMIN").find((group) => group.key === "admin")!.pages.map((page) => page.href), ["/venues", "/admin/users"]);
});

test("the most specific page is active, and detail pages light their group", () => {
  const nav = navFor("ADMIN");
  assert.equal(activePage(nav, "/production/preservation")?.page.label, "Production");
  assert.equal(activePage(nav, "/banquets/abc/prep-sheet")?.group.key, "events");
  assert.equal(activePage(nav, "/items/cleanup")?.group.key, "ordering");
  assert.equal(activePage(nav, "/cleanup")?.page.label, "Cleanup");
  assert.equal(activePage(nav, "/cleanup")?.group.key, "ordering");
  assert.equal(activePage(nav, "/")?.group.key, "today");
  assert.equal(activePage(nav, "/recipes-old"), null);
});

test("Daily prep, Closeout and Prep reports are hidden from every role (no commissary, 2026-11-29)", () => {
  for (const role of ["ADMIN", "MANAGER", "STAFF"]) {
    assert.equal(navFor(role).some((group) => group.pages.some((page) => page.href.startsWith("/prep-orders"))), false);
    // Old links still open the page; they just don't light a section.
    assert.equal(activePage(navFor(role), "/prep-orders/closeout"), null);
  }
});

test("the number on Ordering is invoices needing attention, never the Cleanup backlog", () => {
  const ordering = (role: string) => navFor(role).find((group) => group.key === "ordering")!;
  assert.equal(urgentCount(ordering("MANAGER"), { invoices: 3, cleanup: 40 }), 3);
  assert.equal(urgentCount(ordering("MANAGER"), { invoices: 0, cleanup: 40 }), 0);
  assert.equal(urgentCount(ordering("STAFF"), { invoices: 3, cleanup: 40 }), 0, "staff can't open Invoices");
  assert.equal(ordering("MANAGER").pages[0].badge, "invoices", "the section opens the page its number is about");
  assert.equal(badgeText("invoices", 1), "1 invoice needs attention");
  assert.match(badgeText("cleanup", 2), /^2 ingredients used in recipes need /);
});

test("Admin is in the account menu and every other section is in the top bar", () => {
  assert.deepEqual(navFor("ADMIN").filter((group) => group.account).map((group) => group.key), ["admin"]);
  assert.equal(navFor("STAFF").some((group) => group.account), false);
});

test("the account button shows first and last initials", () => {
  assert.equal(initials("Sample Cook"), "SC");
  assert.equal(initials("  ana maria de la Test "), "AT");
  assert.equal(initials("Cook"), "C");
  assert.equal(initials(""), "?");
});
