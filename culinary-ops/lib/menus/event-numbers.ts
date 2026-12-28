import { convertQty } from "../recipes/units";
import type { DishValues } from "./custom-menu-dish";

// What an à la carte event sells and earns. Food cost is total cost over total sales, so a dish that
// sells forty plates counts forty times. It is never an average of the dishes' percentages.

export type Plate = { orders: number | null; price: number | null; cost: number | null };
export type EventNumbers = {
  dishes: number; // with orders entered
  orders: number;
  sales: number | null; // null while a dish with orders has no price
  cost: number | null; // null while a dish with orders can't be costed
  margin: number | null;
  foodCost: number | null;
  averageOrders: number | null;
  averageMargin: number | null; // per plate sold
};

export function eventNumbers(plates: Plate[]): EventNumbers {
  const sold = plates.filter((plate) => (plate.orders ?? 0) > 0);
  const orders = sold.reduce((sum, plate) => sum + plate.orders!, 0);
  const sales = sold.length && sold.every((plate) => (plate.price ?? 0) > 0) ? sold.reduce((sum, plate) => sum + plate.orders! * plate.price!, 0) : null;
  const cost = sold.length && sold.every((plate) => plate.cost != null) ? sold.reduce((sum, plate) => sum + plate.orders! * plate.cost!, 0) : null;
  const margin = sales != null && cost != null ? sales - cost : null;
  return {
    dishes: sold.length, orders, sales, cost, margin,
    foodCost: sales && cost != null ? cost / sales * 100 : null,
    averageOrders: sold.length ? orders / sold.length : null,
    averageMargin: margin != null && orders > 0 ? margin / orders : null,
  };
}

export type PlateFields = { portionQty: number | null; portionUnit: string | null; portionCost: number | null; recipePrice: number | null };
const number = (text: string) => (text.trim() === "" || !Number.isFinite(Number(text)) ? null : Number(text));

/**
 * One dish as it reads right now, typing included. Plate cost is linear in the portion, so a new portion
 * scales the saved cost. Where the unit can't be converted here, the cost waits for the save.
 */
export function livePlate(dish: PlateFields, values: Pick<DishValues, "portionQty" | "portionUnit" | "menuPrice" | "expectedOrders">): Plate & { ownPrice: boolean; waiting: boolean } {
  const qty = number(values.portionQty), unit = values.portionUnit || dish.portionUnit || "";
  const scaled = dish.portionCost != null && dish.portionQty && qty != null && qty > 0 ? convertQty(qty, unit, dish.portionUnit ?? unit) : null;
  const cost = scaled != null && dish.portionCost != null && dish.portionQty ? dish.portionCost * (scaled / dish.portionQty) : null;
  const own = number(values.menuPrice), ownPrice = own != null && own > 0;
  return { orders: number(values.expectedOrders), price: ownPrice ? own : dish.recipePrice, cost, ownPrice, waiting: cost == null && dish.portionCost != null };
}

/** 70% to 150% of today's price, in whole dollars. */
export function priceRange(price: number) {
  const min = Math.max(1, Math.round(price * 0.7));
  return { min, max: Math.max(min + 1, Math.round(price * 1.5)) };
}

/** Round numbers that cover the data: 0, 20, 40, 60. Starts at zero, or below it when something loses money. */
export function axis(values: number[], steps = 4) {
  const high = Math.max(1, ...values), low = Math.min(0, ...values);
  const rough = (high - low) / steps, power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((size) => size * power).find((size) => size >= rough)!;
  const from = Math.floor(low / step) * step, to = Math.ceil(high / step) * step;
  return { from, to, ticks: Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step) };
}

export type PlotPoint = { id: string; label: string; x: number; y: number }; // pixels from the bottom left
export type LabelSpot = { x: number; y: number }; // middle of the label
const TEXT = 6.9, HEIGHT = 17, DOT = 9;

/**
 * A place beside each dot where its name covers no other name, dot or edge. `first` is placed before the
 * rest and clear of its ring, so the chosen dish always has its name. A dot with no free spot goes unlabeled: the table names it.
 * `captions` are words already on the plot.
 */
export function placeLabels(points: PlotPoint[], size: { width: number; height: number }, first?: string | null, captions: { left: number; right: number; bottom: number; top: number }[] = []): Map<string, LabelSpot> {
  const placed = new Map<string, LabelSpot>(), taken = [...captions];
  const order = [...points].sort((a, b) => Number(b.id === first) - Number(a.id === first) || b.y - a.y);
  for (const point of order) {
    const half = point.label.length * TEXT / 2, ring = point.id === first ? 5 : 0, side = half + DOT + 5 + ring, up = HEIGHT / 2 + DOT + 2 + ring;
    const spots = [[side, 0], [-side, 0], [0, up], [0, -up], [side - 4, up - 4], [-side + 4, up - 4], [side - 4, 4 - up], [4 - side, 4 - up], [0, up + 15], [0, -up - 15], [side, up + 8], [-side, up + 8], [side, -up - 8], [-side, -up - 8]];
    // The chosen dish goes over other dots if it must; its label has its own background.
    for (const overDots of point.id === first ? [false, true] : [false]) for (const [dx, dy] of spots) {
      if (placed.has(point.id)) break;
      const x = point.x + dx, y = point.y + dy;
      const box = { left: x - half, right: x + half, bottom: y - HEIGHT / 2, top: y + HEIGHT / 2 };
      if (box.left < 2 || box.right > size.width - 2 || box.bottom < 2 || box.top > size.height - 2) continue;
      if (taken.some((other) => box.left < other.right + 2 && box.right > other.left - 2 && box.bottom < other.top && box.top > other.bottom)) continue;
      if (!overDots && points.some((other) => other.id !== point.id && other.x + DOT > box.left && other.x - DOT < box.right && other.y + DOT > box.bottom && other.y - DOT < box.top)) continue;
      taken.push(box); placed.set(point.id, { x, y });
    }
  }
  return placed;
}
