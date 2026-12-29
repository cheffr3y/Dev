"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Item } from "@prisma/client";
import type { MeasurementSettings } from "@/lib/ingredients/measurement-data";
import { convertIngredientQty, ingredientPurchaseQuantity } from "@/lib/ingredients/measurements";
import { unitFamily } from "@/lib/recipes/units";
import { money, preciseNum } from "@/lib/recipes/costing";
import { Button, Card, Field, Input, Select } from "./ui";

type Preview = { token: string; unitCost: number; unit: string; blocked: boolean; rows: { id: string; name: string; pricePending:boolean; before: number | null; after: number | null; lines: { id: string; quantity: number; unit: string; purchased: number | null }[] }[] };
const optional = (value: string) => value.trim() ? Number(value) : null;
export function IngredientMeasurements({ item, canEdit, onApplied }: { item: Item; canEdit: boolean; onApplied?: (message: string) => void }) {
  const [unit, setUnit] = useState(item.unit), [packQty, setPackQty] = useState(item.packQty?.toString() ?? ""), [packUnit, setPackUnit] = useState(item.packUnit ?? (item.packQty ? item.unit : ""));
  const [label, setLabel] = useState(item.eachLabel), [weight, setWeight] = useState(item.eachWeightOz?.toString() ?? ""), [density, setDensity] = useState(item.densityGPerMl?.toString() ?? ""), [yieldValue, setYield] = useState(String(item.yieldFactor * 100));
  const [usable, setUsable] = useState(item.measurementReviewedAt ? item.usableCosting : true), [confirmed, setConfirmed] = useState(false), [preview, setPreview] = useState<Preview | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  // The details form saves these too, so follow it.
  const savedFields = [item.unit, item.packQty, item.packUnit].join("|"), [seen, setSeen] = useState(savedFields);
  if (seen !== savedFields) { setSeen(savedFields); setUnit(item.unit); setPackQty(item.packQty?.toString() ?? ""); setPackUnit(item.packUnit ?? (item.packQty ? item.unit : "")); setPreview(null); setConfirmed(false); }
  const operation = useRef<string | null>(null), router = useRouter();
  const settings: MeasurementSettings = { unit, packQty: optional(packQty), packUnit: packUnit.trim() || null, eachLabel: label, eachWeightOz: optional(weight), densityGPerMl: optional(density), yieldFactor: Number(yieldValue) / 100, usableCosting: usable };
  const proposed = { ...item, ...settings };
  const purchased = convertIngredientQty(3, "each", "oz", proposed);
  const rawForNine = ingredientPurchaseQuantity(9, "oz", proposed);
  const share = Number(yieldValue) / 100, trims = share > 0 && share <= 1;
  // Trim is a weight or volume loss; a counted item is still bought whole.
  const edibleCost = usable && trims && share < 1 && item.unitCost > 0 && unit === item.unit && ["weight", "volume"].includes(unitFamily(unit) ?? "") ? item.unitCost / share : null;
  function changed() { setPreview(null); setConfirmed(false); setMessage(""); operation.current = null; }
  async function request(action: "preview" | "apply") {
    setBusy(true); setMessage("");
    if(action==="preview"){setPreview(null);setConfirmed(false);operation.current=null;}
    try {
      if (action === "apply" && !operation.current) operation.current = crypto.randomUUID();
      const response = await fetch("/api/ingredient-measurements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: item.id, settings, ...(action === "apply" ? { token: preview?.token, operationId: operation.current, confirmedBasis: confirmed || preview?.rows.length === 0 } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (action === "preview") setPreview(result);
      else { setPreview(null); setConfirmed(false); 
        const done = "Applied. Recipe costs and ordering now use this.";
        if (onApplied) onApplied(done); else { setMessage(done); router.refresh(); }
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save this review. Retry the same change."); } finally { setBusy(false); }
  }
  return <Card id="ingredient-measurements" className="space-y-4 p-5" aria-label="Ingredient conversions and yield">
    <div><h2 className="text-lg font-semibold">Yield and pack</h2><p className="mt-1 text-sm text-muted">{item.measurementReviewedAt ? "In use for recipe costs and ordering." : item.yieldFactor < 1 ? "Ordering uses this yield. Recipe costs don’t until you preview and apply it." : "Enter what’s left after trimming, then preview and apply it."}</p></div>
    <fieldset disabled={!canEdit || busy} className="space-y-4" onChange={changed}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Edible yield (%)" hint="100 means no trim loss."><Input aria-label="Edible yield" type="number" min="0.0001" max="100" step="any" value={yieldValue} onChange={event=>setYield(event.target.value)} /></Field>
        <Field label="Recipe amounts are"><Select aria-label="Recipe ingredient basis" value={usable ? "usable" : "purchased"} onChange={event=>setUsable(event.target.value==="usable")}><option value="usable">After trimming</option><option value="purchased">Before trimming, as bought</option></Select></Field>
        {item.measurementReviewedAt && <>
          <Field label="Pack quantity"><Input aria-label="Reviewed pack quantity" type="number" min="0.000001" step="any" value={packQty} onChange={event=>setPackQty(event.target.value)} /></Field>
          <Field label="Pack unit"><Input aria-label="Reviewed pack unit" value={packUnit} onChange={event=>setPackUnit(event.target.value)} placeholder="each / lb" /></Field>
        </>}
      </div>
      <details open={item.eachWeightOz != null || item.densityGPerMl != null}><summary className="cursor-pointer text-sm text-action">Weights and conversions</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="One each is a"><Input aria-label="Each label" value={label} placeholder="head" onChange={event=>setLabel(event.target.value)} /></Field>
          <Field label="Weight of one, as bought (oz)"><Input aria-label="Average purchased weight" type="number" min="0.000001" step="any" value={weight} onChange={event=>setWeight(event.target.value)} placeholder="20" /></Field>
          <Field label="Density (g / mL)" hint="Only a measured or trusted value for this product."><Input aria-label="Ingredient density" type="number" min="0.000001" step="any" value={density} onChange={event=>setDensity(event.target.value)} /></Field>
          <Field label="Change cost unit to" hint="The price converts with it."><Input aria-label="Reviewed cost unit" value={unit} onChange={event=>setUnit(event.target.value)} /></Field>
        </div>
      </details>
    </fieldset>
    <div className="rounded-lg bg-stone p-4 text-sm" aria-live="polite">
      {edibleCost != null && <p><strong>{money(item.unitCost, 5)} / {unit} as bought → {money(edibleCost, 5)} / {unit} edible</strong></p>}
      {purchased != null && <p>3 {label || "each"} → {preciseNum(purchased)} oz purchased{trims && <> → {preciseNum(purchased * share)} oz edible</>}</p>}
      {rawForNine != null ? <p>For 9 oz {usable ? "edible" : "as bought"}, buy {preciseNum(rawForNine)} {unit}.</p> : purchased == null && <p>To cost this by weight, add the weight of one under Weights and conversions.</p>}
    </div>
    <p className="text-xs text-muted">Yield is trim loss only. Cooking and smoking loss stay with the recipe or batch. Counted items are bought whole, so yield applies to weight and volume.</p>
    {canEdit && <Button type="button" disabled={busy} onClick={()=>void request("preview")}>{busy ? "Working…" : "Preview recipe cost impact"}</Button>}
    {preview && <div className="space-y-3 border-t border-hairline pt-4"><p className="font-medium">Proposed catalog rate: {preview.unitCost>0 ? money(preview.unitCost,5) : "Price pending"} / {preview.unit}</p><h3 className="font-medium">{preview.rows.length ? `Review ${preview.rows.length} affected recipes` : "No recipes use this yet"}</h3>{preview.rows.length > 0 && <div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Recipe</th><th>Current estimate</th><th>Proposed estimate</th><th>Ingredient quantities</th></tr></thead><tbody>{preview.rows.map(row=><tr className="border-t border-hairline" key={row.id}><td className="py-2"><Link className="text-action underline" href={`/recipes/${row.id}`}>{row.name}</Link></td><td>{money(row.before)}</td><td>{money(row.after)}{row.pricePending && <span className="block text-xs text-watch-700">Ingredient prices pending</span>}</td><td>{row.lines.map(line=><p key={line.id}>{preciseNum(line.quantity)} {line.unit} → {line.purchased == null ? "Conversion needs review" : `${preciseNum(line.purchased)} ${preview.unit} purchased`}</p>)}</td></tr>)}</tbody></table></div>}{preview.blocked && <p role="alert" className="text-sm text-watch-700">Some costs or conversions are unknown. Resolve these before applying.</p>}{preview.rows.length > 0 && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)} /> I checked these recipes, and their amounts are {usable ? "after trimming" : "before trimming, as bought"}.</label>}<Button type="button" disabled={busy || (!confirmed && preview.rows.length > 0) || preview.blocked} onClick={()=>void request("apply")}>Apply to recipes and ordering</Button></div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </Card>;
}
