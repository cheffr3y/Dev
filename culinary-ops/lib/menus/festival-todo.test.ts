import assert from "node:assert/strict";
import test from "node:test";
import { festivalTodo, type FestivalTodoInput } from "./festival-todo";

const done: FestivalTodoInput = { expectedAttendance: 2500, captureRate: 0.2, laborHours: 40, laborRate: 18, boothFee: 300, equipmentCost: 0, disposablesCost: 0, transportCost: 0, otherCost: 0,
  tents: 2, items: [{ recipeLinked: true, price: 12 }, { recipeLinked: true, price: 6 }], mixPctSum: 1, incompleteDishes: 0 };

test("a finished festival has nothing left to do (roadmap 4.8)", () => {
  assert.deepEqual(festivalTodo(done), []);
});

test("a new festival lists what's missing, in planning order, each pointing at its tab", () => {
  const todo = festivalTodo({ ...done, expectedAttendance: 0, captureRate: 0, laborHours: 0, boothFee: 0, tents: 0, items: [], mixPctSum: 0 });
  assert.deepEqual(todo.map(t => [t.key, t.tab]), [["attendance", "overview"], ["capture", "overview"], ["tents", "overview"], ["items", "menu"], ["labor", "accounting"], ["expenses", "accounting"]]);
});

test("menu problems are counted and worded plainly", () => {
  const todo = festivalTodo({ ...done, items: [{ recipeLinked: false, price: 0 }, { recipeLinked: true, price: 0 }], mixPctSum: 0.9, incompleteDishes: 1 });
  assert.deepEqual(todo.map(t => t.text), [
    "Menu mix adds up to 90%, not 100%.",
    "Link a recipe to 1 item; without one there is no food cost.",
    "Set a selling price on 2 items.",
    "1 recipe is missing ingredient prices or units, so food cost is an estimate.",
  ]);
});
