import test from "node:test";
import assert from "node:assert/strict";
import { resolveCurrentUser, type CurrentUser, type StoredUser } from "./current-user";

const stored: CurrentUser = { id: "u1", name: "Sous", email: "sous@example.test", role: "STAFF", homeVenueId: "station" };
const db = (rows: StoredUser[]) => async (id: string) => rows.find(row => row.id === id) ?? null;

test("role and venue come from the database, not the login cookie", async () => {
  // The cookie was issued while this person was an admin at another venue.
  const cookie = { id: "u1", role: "ADMIN", homeVenueId: "brewpub" };
  const user = await resolveCurrentUser(cookie, db([stored]));
  assert.equal(user?.role, "STAFF");
  assert.equal(user?.homeVenueId, "station");
});

test("a removed account has no current user even with a valid cookie", async () => {
  assert.equal(await resolveCurrentUser({ id: "u1" }, db([])), null);
});

test("no cookie means no user and no database read", async () => {
  let reads = 0;
  const load = async () => { reads++; return stored; };
  assert.equal(await resolveCurrentUser(undefined, load), null);
  assert.equal(await resolveCurrentUser({ id: null }, load), null);
  assert.equal(reads, 0);
});

test("a deactivated account has no current user, and history-only fields never leak into the user", async () => {
  assert.equal(await resolveCurrentUser({ id: "u1" }, db([{ ...stored, deactivatedAt: new Date("2026-11-28T00:00:00Z") }])), null);
  const active = await resolveCurrentUser({ id: "u1" }, async () => ({ ...stored, deactivatedAt: null }));
  assert.deepEqual(active, stored);
});
