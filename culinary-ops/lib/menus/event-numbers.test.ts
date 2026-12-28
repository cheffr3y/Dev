import assert from "node:assert/strict";
import test from "node:test";
import { axis, eventNumbers, livePlate, placeLabels, priceRange } from "./event-numbers";

// Invented dishes and prices, shaped so the plain average and the weighted figure differ.
const DISHES: [string, number, number, number][] = [["Harbor Crab Toast", 30, 18, 5.4], ["Roast Squash Tart", 10, 24, 3.6], ["Cider Pork Chop", 40, 42, 12.6], ["Walleye Supper", 25, 38, 13.3], ["Maple Custard", 15, 12, 1.8]];
const plates = (price: Record<string, number> = {}) => DISHES.map(([name, orders, listed, cost]) => ({ orders, price: price[name] ?? listed, cost }));

test("event food cost is total cost over total sales, never an average of the dishes", () => {
  const event = eventNumbers(plates());
  assert.deepEqual([event.orders, event.sales, event.dishes], [120, 3590, 5]);
  assert.ok(Math.abs(event.cost! - 1061.5) < 0.005); assert.ok(Math.abs(event.margin! - 2528.5) < 0.005);
  assert.equal(event.foodCost!.toFixed(1), "29.6");
  const average = DISHES.reduce((sum, [, , price, cost]) => sum + cost / price * 100, 0) / DISHES.length;
  assert.equal(average.toFixed(1), "25.0", "the plain average is a different number");
  assert.equal(event.averageOrders, 24); assert.equal(event.averageMargin!.toFixed(2), "21.07");
  // Trying a price moves sales and food cost; orders and cost stay.
  const tried = eventNumbers(plates({ "Walleye Supper": 44 }));
  assert.deepEqual([tried.orders, tried.sales, tried.cost], [120, 3740, event.cost]); assert.equal(tried.foodCost!.toFixed(1), "28.4");
});

test("a missing price or cost says so instead of shrinking the total", () => {
  const [first, ...rest] = plates();
  assert.equal(eventNumbers([{ ...first, price: null }, ...rest]).sales, null);
  assert.equal(eventNumbers([{ ...first, cost: null }, ...rest]).foodCost, null);
  assert.equal(eventNumbers([{ orders: null, price: null, cost: null }, ...rest]).orders, 90, "a dish with no orders holds nothing up");
  assert.deepEqual(eventNumbers([]), { dishes: 0, orders: 0, sales: null, cost: null, margin: null, foodCost: null, averageOrders: null, averageMargin: null });
});

test("a dish follows what is typed, before it saves", () => {
  const dish = { portionQty: 8, portionUnit: "oz", portionCost: 4, recipePrice: 15 };
  const values = { portionQty: "8", portionUnit: "oz", menuPrice: "", expectedOrders: "" };
  assert.deepEqual(livePlate(dish, values), { orders: null, price: 15, cost: 4, ownPrice: false, waiting: false });
  assert.deepEqual(livePlate(dish, { ...values, portionQty: "1", portionUnit: "lb", menuPrice: "20", expectedOrders: "12" }), { orders: 12, price: 20, cost: 8, ownPrice: true, waiting: false });
  assert.equal(livePlate(dish, { ...values, portionUnit: "each" }).waiting, true);
  assert.deepEqual(priceRange(20), { min: 14, max: 30 }); assert.deepEqual(priceRange(1), { min: 1, max: 2 });
});

test("the plot's axes cover the data and its labels never overlap", () => {
  assert.deepEqual(axis([12, 41.66, 34]).ticks, [0, 20, 40, 60]); assert.deepEqual(axis([-3, 9]).from, -5);
  const size = { width: 400, height: 420 };
  // A crowd in one corner, long names included.
  const points = Array.from({ length: 14 }, (_, i) => ({ id: `d${i}`, label: ["Tartare", "Butternut ravioli", "Oysters"][i % 3], x: 60 + (i % 5) * 34, y: 90 + Math.floor(i / 5) * 30 }));
  const spots = placeLabels(points, size, "d7");
  assert.ok(spots.has("d7"), "the chosen dish always has its name");
  const boxes = [...spots].map(([id, spot]) => { const half = points.find((point) => point.id === id)!.label.length * 3.45; return { id, left: spot.x - half, right: spot.x + half, bottom: spot.y - 8, top: spot.y + 8 }; });
  for (const a of boxes) for (const b of boxes) if (a.id < b.id) assert.ok(a.right <= b.left || b.right <= a.left || a.top <= b.bottom || b.top <= a.bottom, `${a.id} and ${b.id} overlap`);
  for (const box of boxes) assert.ok(box.left >= 0 && box.right <= size.width && box.bottom >= 0 && box.top <= size.height);
});
