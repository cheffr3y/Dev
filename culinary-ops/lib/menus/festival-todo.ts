// Roadmap 4.8: a festival's Overview leads with what is still unfinished, not with $0 totals.
export type FestivalTodoInput = {
  expectedAttendance: number; captureRate: number;
  laborHours: number; laborRate: number;
  boothFee: number; equipmentCost: number; disposablesCost: number; transportCost: number; otherCost: number;
  tents: number;
  items: { recipeLinked: boolean; price: number }[];
  mixPctSum: number;
  incompleteDishes: number;
};
export type FestivalTodo = { key: string; text: string; tab: "overview" | "menu" | "accounting" };

export function festivalTodo(f: FestivalTodoInput): FestivalTodo[] {
  const todo: FestivalTodo[] = [];
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  if (!(f.expectedAttendance > 0)) todo.push({ key: "attendance", text: "Set the expected attendance.", tab: "overview" });
  if (!(f.captureRate > 0)) todo.push({ key: "capture", text: "Set the capture rate (share of attendees who buy food).", tab: "overview" });
  if (!f.tents) todo.push({ key: "tents", text: "Add the tents or stations.", tab: "overview" });
  if (!f.items.length) todo.push({ key: "items", text: "Add the food items and their prices.", tab: "menu" });
  else {
    if (Math.abs(f.mixPctSum - 1) >= 0.005) todo.push({ key: "mix", text: `Menu mix adds up to ${Math.round(f.mixPctSum * 100)}%, not 100%.`, tab: "menu" });
    const unlinked = f.items.filter(item => !item.recipeLinked).length;
    if (unlinked) todo.push({ key: "recipes", text: `Link a recipe to ${plural(unlinked, "item")}; without one there is no food cost.`, tab: "menu" });
    const unpriced = f.items.filter(item => !(item.price > 0)).length;
    if (unpriced) todo.push({ key: "prices", text: `Set a selling price on ${plural(unpriced, "item")}.`, tab: "menu" });
  }
  if (f.incompleteDishes) todo.push({ key: "costs", text: `${plural(f.incompleteDishes, "recipe")} ${f.incompleteDishes === 1 ? "is" : "are"} missing ingredient prices or units, so food cost is an estimate.`, tab: "menu" });
  if (!(f.laborHours > 0) || !(f.laborRate > 0)) todo.push({ key: "labor", text: "Enter labor hours and rate.", tab: "accounting" });
  if (![f.boothFee, f.equipmentCost, f.disposablesCost, f.transportCost, f.otherCost].some(cost => cost > 0)) todo.push({ key: "expenses", text: "Enter event expenses (booth, equipment, disposables, transport), or confirm there are none.", tab: "accounting" });
  return todo;
}
