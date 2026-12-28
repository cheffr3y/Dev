"use client";

import { useMemo, useState } from "react";
import { ComboPicker, type ComboOption } from "@/components/ComboPicker";
import { Button, Field, Input, Select } from "@/components/ui";
import { UNIT_OPTIONS, unitLabel } from "@/lib/recipes/units";
import { money, num } from "@/lib/recipes/costing";
import { addSubRecipe } from "./actions";

type Option = { id: string; name: string; yieldQty: number; yieldUnit: string; cost: number };
type LinkedComponent = { childId: string; quantity: number; unit: string };

// Add-sub-recipe form. Unlike a plain text field, the quantity unit is tied to
// the chosen recipe's yield unit: pick "Texas BBQ Sauce" (yields in gallons)
// and the unit snaps to gallons, so you enter "2.5 gal", not a free-form value
// the costing/scaling math can't interpret. Other convertible units are still
// selectable (e.g. enter quarts of a gallon-yield sauce) and get converted.
export function SubRecipeForm({ parentId, options, linked, initialChildId = "" }: { parentId: string; options: Option[]; linked: LinkedComponent[]; initialChildId?: string }) {
  const [childId, setChildId] = useState(initialChildId);
  const [unit, setUnit] = useState(linked.find(component => component.childId === initialChildId)?.unit ?? "serving");

  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const selected = byId.get(childId);
  const existing = linked.find(component => component.childId === childId);

  const comboOptions: ComboOption[] = useMemo(
    () => options.map((o) => ({ id: o.id, label: o.name, meta: `${money(o.cost)} / ${num(o.yieldQty)} ${o.yieldUnit}` })),
    [options],
  );

  // Unit dropdown: the recipe's own yield unit first (so it's the default and
  // always available even if it's a free-text unit like "servings"), then the
  // standard kitchen units.
  const unitGroups = useMemo(() => {
    const customUnits = [...new Set([selected?.yieldUnit, existing?.unit])]
      .filter((unit): unit is string => !!unit && !UNIT_OPTIONS.some(group => group.units.includes(unit)));
    const groups = customUnits.length
      ? [{ group: "Recipe units", units: customUnits }, ...UNIT_OPTIONS]
      : UNIT_OPTIONS;
    return groups;
  }, [selected?.yieldUnit, existing?.unit]);

  return (
    <div className="recipe-sub-form">
      <form action={addSubRecipe} data-unsaved={selected && !existing ? "true" : "false"} aria-label={initialChildId ? "Edit sub-recipe" : "Add sub-recipe"} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="parentId" value={parentId} />
        <div className="min-w-[180px] flex-1">
          <Field label="Add sub-recipe">
            <ComboPicker
              options={comboOptions}
              name="childId"
              defaultId={initialChildId}
              selectOnTab
              placeholder="Search recipes…"
              onSelect={(o) => {
                setChildId(o?.id ?? "");
                const opt = o ? byId.get(o.id) : undefined;
                if (opt) setUnit(linked.find(component => component.childId === opt.id)?.unit ?? opt.yieldUnit);
              }}
            />
          </Field>
        </div>
        <div className="w-24">
          <Field label="Qty">
            <Input key={childId} name="quantity" type="number" step="any" min="0.01" defaultValue={existing?.quantity ?? 1} required disabled={!selected} />
          </Field>
        </div>
        <div className="w-32">
          <Field label="Unit">
            <Select name="unit" value={unit} onChange={(e) => setUnit(e.target.value)} disabled={!selected} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }}>
              {unitGroups.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.units.map((u) => (
                    <option key={u} value={u}>
                      {unitLabel(u)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
        </div>
        <Button type="submit" disabled={!selected}>
          {existing ? "Update sub-recipe" : "Add"}
        </Button>
      </form>
    </div>
  );
}
