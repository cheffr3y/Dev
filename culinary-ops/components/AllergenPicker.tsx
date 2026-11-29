import { MAJOR_ALLERGENS, COMMON_ALLERGENS, type Allergen } from "@/lib/recipes/allergens";

// Ingredient/manual recipe tags post as repeated `allergen` fields.
// Inherited tags are displayed but never copied into manual selections.
export function AllergenPicker({
  selected,
  inherited = new Map(),
  form,
}: {
  selected: string[];
  inherited?: Map<string, string>;
  form?: string;
}) {
  const own = new Set(selected);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold">Allergens</legend>
      <AllergenColumn label="Major (Big 9)" allergens={MAJOR_ALLERGENS} own={own} inherited={inherited} form={form} />
      <AllergenColumn label="Also common" allergens={COMMON_ALLERGENS} own={own} inherited={inherited} form={form} />
      <p className="text-xs text-zinc-500">Wheat always includes Gluten. Tick Gluten on its own for barley, rye or malt, including beer.</p>
    </fieldset>
  );
}

function AllergenColumn({
  label,
  allergens,
  own,
  inherited,
  form,
}: {
  label: string;
  allergens: Allergen[];
  own: Set<string>;
  inherited: Map<string, string>;
  form?: string;
}) {
  return (
    <div>
      <p className="mb-1.5 text-xs uppercase tracking-[0.06em] text-zinc-400 font-semibold">{label}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {allergens.map((a) => {
          const via = inherited.get(a.key);
          const isInherited = via != null;
          const checked = isInherited || own.has(a.key);
          return (
            <label
              key={a.key}
              className={
                "flex items-center gap-2 text-sm " +
                (isInherited ? "text-zinc-500" : "cursor-pointer text-ink")
              }
              title={isInherited ? `Inherited from “${via}” — edit its allergen tags there` : a.hint}
            >
              <input
                type="checkbox"
                name="allergen"
                form={form}
                value={a.key}
                defaultChecked={checked}
                disabled={isInherited}
                className="h-4 w-4 shrink-0 rounded border-zinc-300 text-primary focus:ring-form-focus disabled:opacity-60"
              />
              <span className="min-w-0 truncate">
                {a.label}
                {isInherited && (
                  <span className="ml-1 text-xs uppercase tracking-[0.02em] text-zinc-400 font-semibold">
                    via {via}
                  </span>
                )}
                {!isInherited && a.key === "gluten" && own.has("wheat") && (
                  <span className="ml-1 text-xs uppercase tracking-[0.02em] text-zinc-400 font-semibold">
                    with wheat
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
