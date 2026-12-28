import assert from "node:assert/strict";
import test from "node:test";
import { LOST_CONNECTION, RowSaves, rowStatus, rowValue, type SaveReply } from "./row-saves";

// A server whose replies the test releases one at a time.
function setup() {
  const sent: Array<{ id: string; patch: Record<string, string>; reply: (reply: SaveReply) => void; drop: () => void }> = [];
  let settled = 0;
  const saves = new RowSaves((id, patch) => new Promise((resolve, reject) => sent.push({ id, patch, reply: resolve, drop: () => reject(new Error("offline")) })), (_field, a, b) => a === b, () => { settled++; });
  const base = { price: "5", qty: "1" };
  const shown = (field: string, version = 0, page: Record<string, string> = base) => rowValue(saves.row("a"), field, page, version);
  const leave = (id = "a", problem: string | null = null) => saves.leave(id, base, 0, () => problem);
  const tick = () => new Promise((done) => setTimeout(done, 0));
  return { saves, sent, base, shown, leave, tick, settled: () => settled };
}

test("a slow reply never overwrites newer typing, and saves go one at a time in order", async () => {
  const { saves, sent, shown, leave, tick } = setup();
  saves.type("a", { price: "6" }); leave();
  saves.type("a", { price: "7" });
  assert.equal(sent.length, 1, "typing alone sends nothing");
  leave();
  assert.equal(sent.length, 1, "the second save waits for the first");
  saves.type("a", { price: "70" }); // back in the box, still typing
  sent[0].reply({ ok: true, version: 1 }); await tick();
  assert.equal(shown("price"), "70");
  assert.deepEqual(sent[1].patch, { price: "7" }, "sends what was there when the row was left, not the half-typed value");
  sent[1].reply({ ok: true, version: 2 }); await tick();
  assert.equal(shown("price"), "70"); assert.equal(rowStatus(saves.row("a")).state, "unsaved");
  leave(); assert.deepEqual(sent[2].patch, { price: "70" });
});

test("putting a value back while the other one is saving still saves the original", async () => {
  const { saves, sent, leave, tick } = setup();
  saves.type("a", { price: "6" }); leave();
  saves.type("a", { price: "5" }); leave();
  sent[0].reply({ ok: true, version: 1 }); await tick();
  assert.deepEqual(sent[1].patch, { price: "5" });
});

test("the saved value shows until the page catches up, then the page leads", async () => {
  const { saves, sent, shown, leave, tick, settled } = setup();
  saves.type("a", { price: "6" }); leave(); sent[0].reply({ ok: true, version: 10 }); await tick();
  assert.equal(rowStatus(saves.row("a")).state, "saved"); assert.equal(settled(), 1);
  assert.equal(shown("price", 9), "6", "an older page doesn't bring the old price back");
  assert.equal(shown("price", 11, { price: "8" }), "8", "someone else's later change shows");
});

test("a lost connection keeps what was typed, and Retry sends it with anything newer", async () => {
  const { saves, sent, shown, leave, tick, settled } = setup();
  saves.type("a", { price: "6" }); leave(); sent[0].drop(); await tick();
  assert.deepEqual(rowStatus(saves.row("a")), { state: "error", message: LOST_CONNECTION });
  assert.equal(shown("price"), "6"); assert.equal(saves.unsaved(), true); assert.equal(settled(), 0);
  saves.retry("a"); sent[1].reply({ ok: true, version: 1 }); await tick();
  assert.equal(saves.unsaved(), false); assert.equal(rowStatus(saves.row("a")).state, "saved");
});

test("a value that needs fixing isn't sent", () => {
  const { saves, sent, leave } = setup();
  saves.type("a", { qty: "" }); leave("a", "Enter a portion.");
  assert.equal(sent.length, 0); assert.deepEqual(rowStatus(saves.row("a")), { state: "error", message: "Enter a portion." });
  saves.type("a", { qty: "2" }); leave(); assert.deepEqual(sent[0].patch, { qty: "2" });
});

test("rows save side by side, and settling waits for all of them", async () => {
  const { saves, sent, leave, tick, settled } = setup();
  saves.type("a", { price: "6" }); leave("a"); saves.type("b", { price: "9" }); leave("b");
  assert.deepEqual(sent.map((s) => s.id), ["a", "b"]);
  let done = false; void saves.settle().then(() => { done = true; });
  sent[1].reply({ ok: true, version: 1 }); await tick(); assert.equal(done, false);
  sent[0].reply({ ok: true, version: 2 }); await tick(); assert.equal(done, true); assert.equal(settled(), 1, "one refresh for both");
});

test("leaving without a change sends nothing, and a removed row stops asking", async () => {
  const { saves, sent, leave, tick } = setup();
  leave(); saves.type("a", { price: "5" }); leave(); await tick();
  assert.equal(sent.length, 0); assert.equal(saves.unsaved(), false);
  saves.type("a", { price: "6" }); leave(); sent[0].drop(); await tick();
  saves.keepOnly(["b"]); assert.equal(saves.unsaved(), false);
});
