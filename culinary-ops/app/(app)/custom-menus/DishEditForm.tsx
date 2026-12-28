"use client";

import { Field, Input, Textarea } from "@/components/ui";
import { countsOrders, CUSTOM_MENU_SECTIONS, DISH_ROLES, dishRole, ROLE_TEXT, type CustomMenuStyle } from "@/lib/menus/custom-menu";
import type { DishField, DishValues } from "@/lib/menus/custom-menu-dish";
import { unitLabel } from "@/lib/recipes/units";
import { defaultUnit, unitsFor, UnitSelect, type CustomMenuIngredientOption, type CustomMenuRecipeOption } from "./CustomMenuForms";
import { useDish } from "./DishSaves";

// Everything about a dish already on the menu. It saves when the chef moves on; see DishSaves.
export function DishEditForm({ id, saved, recipe, item, portionUnit, recipePrice, guestCount, style }: {
  id: string; saved: DishValues; recipe: CustomMenuRecipeOption | null; item: CustomMenuIngredientOption | null;
  portionUnit: string | null; recipePrice: number | null; guestCount: number; style: CustomMenuStyle;
}) {
  const dish = useDish(id, saved);
  const ticketed = style === "TICKETED", role = dishRole(dish.value("role"));
  const byOrders = countsOrders(style, role);
  const source = recipe ? { kind: "recipe" as const, yieldUnit: recipe.yieldUnit } : item ? { kind: "item" as const, item } : null;
  const units = unitsFor(source), formId = `custom-line-${id}`;
  const text = (field: DishField) => ({ name: field, value: dish.value(field), onChange: (event: { target: { value: string } }) => dish.set({ [field]: event.target.value }) });
  // An amount goes with the unit shown beside it, even when no unit was saved before.
  const amount = (field: "portionQty" | "totalQty", unit: "portionUnit" | "totalUnit") => ({
    ...text(field), type: "number", min: "0", step: "any",
    onChange: (event: { target: { value: string } }) => dish.set({ [field]: event.target.value, ...(dish.value(unit) ? {} : { [unit]: defaultUnit(source) }) }),
  });
  const unitSelect = (field: "portionUnit" | "totalUnit", label: string) => <UnitSelect name={field} label={label} units={units} value={dish.value(field) || defaultUnit(source)} onChange={(unit) => dish.set({ [field]: unit })} placeholder="—" />;

  return <form id={formId} data-dish="" className="space-y-3" onSubmit={(event) => event.preventDefault()} {...dish.leaving}>
    {ticketed && <fieldset>
      <legend className="mb-2 text-sm font-medium text-ink">How does a guest get this?</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {DISH_ROLES.map((value) => <label key={value} className={`cursor-pointer rounded-lg border p-2.5 ${role === value ? "border-primary bg-primary/10" : "border-hairline hover:border-zinc-400"}`}>
          <span className="flex items-center gap-2 text-sm font-medium text-ink"><input type="radio" name="role" value={value} checked={role === value} onChange={() => dish.set({ role: value })} />{ROLE_TEXT[value].label}</span>
          <span className="mt-1 block text-xs text-zinc-600">{ROLE_TEXT[value].detail}</span>
        </label>)}
      </div>
    </fieldset>}
    {style === "A_LA_CARTE" && <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Menu price"><Input {...text("menuPrice")} aria-label="Menu price" type="number" min="0" step="0.01" placeholder={recipePrice != null ? `${recipePrice.toFixed(2)} from the recipe` : "No price yet"} /></Field>
      <Field label="Expected orders"><Input {...text("expectedOrders")} aria-label="Expected orders" type="number" min="0" step="1" placeholder="None yet" /></Field>
      <Field label="Portion size"><Input {...text("portionQty")} aria-label="Portion size" type="number" min="0" step="any" onChange={(event) => dish.set({ portionQty: event.target.value, portionUnit: dish.value("portionUnit") || portionUnit || defaultUnit(source) })} /></Field>
      <Field label="Portion unit"><UnitSelect name="portionUnit" label="Portion unit" units={units} value={dish.value("portionUnit") || portionUnit || defaultUnit(source)} onChange={(unit) => dish.set({ portionUnit: unit })} placeholder="None" /></Field>
    </div>}
    {style !== "A_LA_CARTE" && <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={byOrders ? "Portion (one plate)" : "Portion per guest"}><Input {...amount("portionQty", "portionUnit")} /></Field>
        <Field label="Portion unit">{unitSelect("portionUnit", "Portion unit")}</Field>
        {byOrders ? <>
          {role === "EXTRA" && <Field label="Price of this extra ($, optional)"><Input {...text("menuPrice")} type="number" min="0" step="0.01" placeholder="Set it later" /></Field>}
          <Field label={role === "CHOICE" ? "Guests picking this (optional)" : "Number sold (optional)"}><Input {...text("expectedOrders")} type="number" min="0" step="1" placeholder="For prep and ordering" /></Field>
        </> : <>
          <Field label="Or fixed total"><Input {...amount("totalQty", "totalUnit")} placeholder="Overrides per guest" /></Field>
          <Field label="Total unit">{unitSelect("totalUnit", "Total unit")}</Field>
        </>}
      </div>
      <p className="text-xs text-zinc-500">
        {recipe ? `Recipe yields ${recipe.yieldQty} ${unitLabel(recipe.yieldUnit)} per batch. ` : ""}
        {item ? `Bought at $${item.unitCost.toFixed(2)} per ${unitLabel(item.unit)}. ` : ""}
        {role === "CHOICE" && ticketed ? "The ticket covers this dish, so it has no price of its own. Give every option for the same course the same section name."
          : byOrders ? "A price adds food cost % and margin." : `Per guest × ${guestCount} guests, unless a fixed total is entered.`}
      </p>
    </>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Section">
        <Input aria-label="Section" {...text("section")} list={`${formId}-sections`} />
        <datalist id={`${formId}-sections`}>{CUSTOM_MENU_SECTIONS.map((section) => <option key={section} value={section} />)}</datalist>
      </Field>
      <Field label="Menu title (optional)"><Input {...text("menuTitle")} maxLength={200} placeholder={recipe?.name ?? item?.name ?? "Uses the recipe or ingredient name"} /></Field>
      <Field label="Order on menu"><Input {...text("sortOrder")} type="number" min="0" step="1" /></Field>
    </div>
    <Field label="Menu description (optional, prints on the menu page)"><Textarea {...text("menuDescription")} rows={2} maxLength={2000} placeholder="How the dish reads on the menu" /></Field>
  </form>;
}
