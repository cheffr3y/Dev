import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup as html } from "react-dom/server";
import { FoodCostBar, ValueBars } from "./Bars";
import { SegmentedControl } from "./SegmentedControl";
import { KeyFigures, Notice, TwoPane } from "./ui";
import { WhatIfSlider } from "./WhatIfSlider";

// Every number here is made up.
test("food cost: the bar runs 0 to 40% with a tick at the target, and red means over", () => {
  const under = html(<FoodCostBar percent={20} target={30} />);
  assert.match(under, /bg-data" style="width:50%"/);
  assert.match(under, /style="left:75%"/);
  assert.doesNotMatch(under, /danger|over the/);
  assert.doesNotMatch(html(<FoodCostBar percent={30} target={30} />), /danger/, "on target is not over");
  const over = html(<FoodCostBar percent={62.7} target={30} />);
  assert.match(over, /bg-danger-data" style="width:100%"/, "past the end of the scale, the bar stops at the edge");
  assert.match(over, /font-semibold text-danger">62\.7%<span class="sr-only"> over the 30% target/, "said in words as well as color");
});

test("food cost that can't be known is said in words, never drawn as zero", () => {
  for (const percent of [null, NaN, Infinity]) {
    assert.equal(html(<FoodCostBar percent={percent} target={30} missing="Missing a price" />), '<span class="text-warn">Missing a price</span>');
  }
});

test("value bars are scaled to the largest row and keep their numbers", () => {
  const rows = [{ id: "a", name: "Test shrimp", value: 8 }, { id: "b", name: "Test citrus", value: 2 }, { id: "c", name: "Test salt", value: 0 }];
  const out = html(<ValueBars label="Cost by ingredient" rows={rows} format={(value) => "$" + value.toFixed(2)} />);
  assert.deepEqual([...out.matchAll(/width:([\d.]+)%/g)].map((match) => match[1]), ["100", "25", "0"]);
  assert.match(out, /\$8\.00/);
  assert.doesNotMatch(html(<ValueBars label="Nothing yet" rows={[{ id: "c", name: "Test salt", value: 0 }]} format={String} />), /NaN/);
});

test("a segmented control says which choice is on", () => {
  const out = html(<SegmentedControl label="Show" value="work" onChange={() => {}} options={[{ value: "all", label: "All" }, { value: "work", label: "Needs work" }]} />);
  assert.match(out, /role="group" aria-label="Show"/);
  assert.deepEqual([...out.matchAll(/aria-pressed="(\w+)"[^>]*>([^<]+)/g)].map((match) => [match[2], match[1]]), [["All", "false"], ["Needs work", "true"]]);
});

test("a what-if slider is labelled and speaks its value the way it is shown", () => {
  const out = html(<WhatIfSlider label="Menu price" value={24} min={20} max={28} step={0.5} format={(value) => "$" + value.toFixed(2)} onChange={() => {}} />);
  const id = out.match(/<label for="([^"]+)"/)![1];
  assert.ok(out.includes('<input id="' + id + '" type="range"'));
  assert.match(out, /aria-valuetext="\$24\.00"/);
  assert.match(out, /--filled:50%/);
});

test("notices, key figures and the side panel read in order", () => {
  assert.match(html(<Notice kind="danger" title="3 dishes are over target.">Check their prices.</Notice>), /bg-danger-bg.*text-danger">3 dishes are over target\.<\/strong> Check their prices\./);
  assert.match(html(<Notice kind="warn" title="Prices are missing." />), /bg-warn-bg.*text-warn/);
  assert.match(html(<KeyFigures figures={[{ label: "Food cost", value: "24.0%", note: "Target 30%" }]} />), /<dt[^>]*>Food cost<\/dt><dd[^>]*>24\.0%<\/dd><dd[^>]*>Target 30%/);
  assert.match(html(<TwoPane panelLabel="Selected dish" panel={<p>Panel</p>}><p>List</p></TwoPane>), /List.*<aside aria-label="Selected dish" aria-live="polite" class="two-pane-panel"><div class="two-pane-stay"><p>Panel/);
});
