import assert from "node:assert/strict";
import test from "node:test";
import { loginPath, safeReturnTo } from "./login-return";

test("signing in returns to the page that was asked for, filters included", () => {
  assert.equal(loginPath("/recipes", "?q=test&sort=name"), "/login?returnTo=%2Frecipes%3Fq%3Dtest%26sort%3Dname");
  assert.equal(loginPath("/recipes", "?q=test&_rsc=abc"), "/login?returnTo=%2Frecipes%3Fq%3Dtest", "Next's own parameter is dropped");
  assert.equal(safeReturnTo(new URLSearchParams(loginPath("/items", "?q=a%26b").split("?")[1]).get("returnTo")), "/items?q=a%26b");
});

test("pages that are no place to land fall back to Today", () => {
  for (const path of ["/", "/api/search", "/login", "/session-ended"]) assert.equal(loginPath(path), "/login");
  assert.equal(safeReturnTo("/session-ended"), "/");
});
