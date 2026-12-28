// Editing one dish on a Custom Menu. The browser and the server use the same rules, so a
// half-typed amount is caught before it is sent and refused if it arrives anyway.
import { countsOrders, dishRole, DISH_ROLES, type CustomMenuLine } from "./custom-menu";

const NUMBERS = ["portionQty", "totalQty", "menuPrice", "expectedOrders", "sortOrder"] as const;
const TEXTS = ["portionUnit", "totalUnit", "section", "role", "menuTitle", "menuDescription"] as const;
export type DishField = (typeof NUMBERS)[number] | (typeof TEXTS)[number];
export const DISH_FIELDS: readonly DishField[] = [...NUMBERS, ...TEXTS];
/** What the form shows: always text, with blank for "not set". */
export type DishValues = Record<DishField, string>;

const LABEL: Record<DishField, string> = {
  portionQty: "Portion", totalQty: "Fixed total", menuPrice: "Price", expectedOrders: "Expected orders", sortOrder: "Order on menu",
  portionUnit: "Portion unit", totalUnit: "Total unit", section: "Section", role: "How a guest gets this", menuTitle: "Menu title", menuDescription: "Menu description",
};
const LONGEST: Partial<Record<DishField, number>> = { portionUnit: 40, totalUnit: 40, section: 100, menuTitle: 200, menuDescription: 2000 };
const AMOUNTS: DishField[] = ["portionQty", "portionUnit", "totalQty", "totalUnit", "role"];
const isNumber = (field: DishField) => (NUMBERS as readonly string[]).includes(field);

export function dishValues(line: Pick<CustomMenuLine, "portionQty" | "portionUnit" | "totalQty" | "totalUnit" | "menuPrice" | "expectedOrders" | "sortOrder" | "section" | "role" | "menuTitle" | "menuDescription">): DishValues {
  const text = (value: string | number | null | undefined) => (value == null ? "" : String(value));
  return {
    portionQty: text(line.portionQty), portionUnit: text(line.portionUnit), totalQty: text(line.totalQty), totalUnit: text(line.totalUnit),
    menuPrice: text(line.menuPrice), expectedOrders: text(line.expectedOrders), sortOrder: text(line.sortOrder), section: text(line.section),
    role: dishRole(line.role), menuTitle: text(line.menuTitle), menuDescription: text(line.menuDescription),
  };
}

/** "6.50" and "6.5" are the same price, so retyping one as the other is not a change. */
export function sameDishValue(field: string, a: string, b: string): boolean {
  const left = a.trim(), right = b.trim();
  if (left === right) return true;
  return isNumber(field as DishField) && left !== "" && right !== "" && Number(left) === Number(right);
}

export type DishData = Partial<{
  portionQty: number | null; totalQty: number | null; menuPrice: number | null; expectedOrders: number | null; sortOrder: number;
  portionUnit: string | null; totalUnit: string | null; section: string; role: string; menuTitle: string | null; menuDescription: string | null;
}>;

/** Check only what changed, against the dish as it will be. Returns the values to store, or what to fix. */
export function readDishChange(before: DishValues, patch: Partial<DishValues>, style: string | null | undefined): { ok: true; data: DishData } | { ok: false; error: string } {
  const fields = DISH_FIELDS.filter((field) => patch[field] !== undefined);
  const data: Record<string, string | number | null> = {};
  for (const field of fields) {
    const value = patch[field]!.trim();
    if (isNumber(field)) {
      const number = Number(value);
      if (value !== "" && !Number.isFinite(number)) return { ok: false, error: `${LABEL[field]} isn't a number yet.` };
      if (number < 0 || number > (field === "sortOrder" ? 100_000 : 1_000_000)) return { ok: false, error: `${LABEL[field]} is out of range.` };
      if (field === "sortOrder" && (value === "" || !Number.isInteger(number))) return { ok: false, error: "Order on menu needs a whole number." };
      data[field] = value === "" ? null : number;
    } else {
      if (value.length > (LONGEST[field] ?? 200)) return { ok: false, error: `${LABEL[field]} is too long.` };
      if (field === "section" && !value) return { ok: false, error: "Give this dish a section." };
      if (field === "role" && !(DISH_ROLES as readonly string[]).includes(value)) return { ok: false, error: "Choose how a guest gets this dish." };
      data[field] = field === "section" || field === "role" ? value : value || null;
    }
  }
  if (fields.some((field) => AMOUNTS.includes(field))) {
    const after = { ...before, ...patch };
    const portion = Number(after.portionQty) > 0, total = Number(after.totalQty) > 0;
    if (countsOrders(style, after.role)) { if (!portion) return { ok: false, error: "Enter a portion size for one plate." }; }
    else if (!portion && !total) return { ok: false, error: "Enter a portion per guest or a fixed total." };
  }
  return { ok: true, data: data as DishData };
}
