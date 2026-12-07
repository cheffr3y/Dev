import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyHostRedirect } from "./legacy-host";

const NEW = "https://angryshallot.com";

test("old host goes to the same path and query on the new domain", () => {
  const url = legacyHostRedirect("http://10.0.0.5:8080/production/jobs/abc?from=qr", "foxtownhq.thecatmeows.com", NEW);
  assert.equal(url?.toString(), "https://angryshallot.com/production/jobs/abc?from=qr");
});

test("forwarded host lists, ports and case are handled", () => {
  assert.equal(legacyHostRedirect("http://x/", "FoxtownHQ.thecatmeows.com:443, proxy", NEW)?.toString(), "https://angryshallot.com/");
});

test("the new domain and unknown hosts are served normally", () => {
  assert.equal(legacyHostRedirect("http://x/recipes", "angryshallot.com", NEW), null);
  assert.equal(legacyHostRedirect("http://x/recipes", "www.angryshallot.com", NEW), null);
  assert.equal(legacyHostRedirect("http://x/recipes", "localhost:3000", NEW), null);
});

test("no redirect without a public origin, or when it still points at the old host", () => {
  assert.equal(legacyHostRedirect("http://x/", "foxtownhq.thecatmeows.com", undefined), null);
  assert.equal(legacyHostRedirect("http://x/", "foxtownhq.thecatmeows.com", "https://foxtownhq.thecatmeows.com"), null);
  assert.equal(legacyHostRedirect("http://x/", "foxtownhq.thecatmeows.com", "not a url"), null);
});
