"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ComboPicker } from "@/components/ComboPicker";
import { RecipeCosting } from "@/components/RecipeCosting";
import { Button, Input, Select } from "@/components/ui";
import { recipeCostSheet, type CostSheetRecipe } from "@/lib/recipes/recipe-cost-sheet";
import { specialCostingSchema, specialGraphProblems, type SpecialDraft } from "@/lib/recipes/special-costing";
import { promoteSpecial, saveSpecial } from "./actions";
import { planSpecialPromotion } from "@/lib/recipes/special-promotion";
import Link from "next/link";
type Item = CostSheetRecipe["items"][number]["item"] & {id:string};
type Recipe = CostSheetRecipe & {name:string};
export function SpecialsWorkspace({initial,savedId,savedRevision,promoted,defaultVenueId,items,recipes,venues}:{initial:SpecialDraft|null;savedId?:string;savedRevision?:number;promoted?:{id:string;name:string}|null;defaultVenueId:string;items:Item[];recipes:Recipe[];venues:{id:string;name:string}[]}) {
  const router=useRouter();
  const [sources,setSources]=useState<Record<string,string>>({});
  const [draft,setDraft]=useState<SpecialDraft>(initial??{name:"Tonight’s special",venueId:defaultVenueId,menuPrice:0,nodes:[{id:"special-root",name:"Tonight’s special",yieldQty:1,yieldUnit:"servings",lines:[]}]});
  const [id,setId]=useState(savedId),[revision,setRevision]=useState<number|null>(savedRevision??null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  function change(next:SpecialDraft){setDraft(next);setDirty(true);setMessage("");}
  useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(dirty){event.preventDefault();event.returnValue="";}};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  const nodes:Recipe[]=draft.nodes.map(node=>({...node,menuPrice:node.id===draft.nodes[0].id?draft.menuPrice:null,items:node.lines.filter(l=>l.kind==="ingredient").flatMap(line=>{const item=items.find(i=>i.id===line.sourceId);return item?[{id:line.id,quantity:line.quantity,unit:line.unit,item}]:[];}),components:node.lines.filter(l=>l.kind==="recipe").map(line=>({id:line.id,childId:line.sourceId,quantity:line.quantity,unit:line.unit,child:{name:draft.nodes.find(n=>n.id===line.sourceId)?.name??recipes.find(r=>r.id===line.sourceId)?.name??"Unavailable recipe"}}))}));
  const all=[...nodes,...recipes],problems=specialGraphProblems(all);
  if(!specialCostingSchema.safeParse(draft).success)problems.push("Complete all names, quantities and yield units with valid positive values.");
  if(draft.nodes.some(n=>n.lines.some(l=>l.kind==="ingredient"&&!items.some(i=>i.id===l.sourceId))))problems.push("An ingredient is unavailable. Replace it before using this costing.");
  const reachable=new Set<string>();
  function collect(id:string){if(reachable.has(id))return;reachable.add(id);all.find(n=>n.id===id)?.components.forEach(c=>collect(c.childId));}
  collect(nodes[0].id);
  const sheets=problems.length?[]:all.filter(n=>reachable.has(n.id)).map(node=>({node,costs:recipeCostSheet(node,all,1)}));
  if(sheets.some(s=>!Number.isFinite(s.costs.totalCost)||s.costs.ingredients.some(l=>!l.converted||l.unitCost<=0)||s.costs.components.some(l=>!l.converted)))problems.push("Some ingredients have missing prices or incompatible units. Resolve the flagged lines before relying on totals.");
  // Roadmap 4.5: preview exactly what promotion creates; the server checks the same plan again.
  const promotion=planSpecialPromotion(draft,{items:items.map(i=>({id:i.id,name:i.name})),recipes:recipes.map(r=>({id:r.id,name:r.name}))});
  function updateNode(index:number,patch:Partial<SpecialDraft["nodes"][number]>){change({...draft,nodes:draft.nodes.map((node,i)=>i===index?{...node,...patch}:node)});}
  async function promote(){
    if(id==null||revision==null||!promotion.ok)return;
    const count=promotion.recipes.length;
    if(!window.confirm(`Create ${count} new ${count===1?"recipe":"recipes"} from this special? Existing recipes are not changed.`))return;
    setBusy(true);setMessage("");
    try{const result=await promoteSpecial({id,revision});if(!result.ok)throw new Error(result.error);router.push(`/recipes/${result.recipeId}?edit=1`);}
    catch(error){setMessage(error instanceof Error?error.message:"Unable to promote this special.");setBusy(false);}
  }
  async function save(){setBusy(true);setMessage("");try{const nextId=id??crypto.randomUUID();setId(nextId);const result=await saveSpecial({id:nextId,revision,payload:draft});if(!result.ok)throw new Error(result.error);setRevision(result.revision??0);setDirty(false);setMessage("Costing saved to your account.");router.replace(`/specials?id=${nextId}`);router.refresh();}catch(error){setMessage(error instanceof Error?error.message:"Unable to save costing.");}finally{setBusy(false);}}
  return <div className="space-y-5">
    <fieldset disabled={busy} className="no-print min-w-0 space-y-4"><div className="grid gap-3 sm:grid-cols-3"><label className="min-w-0">Special name<Input value={draft.name} onChange={e=>change({...draft,name:e.target.value,nodes:draft.nodes.map((n,i)=>i===0?{...n,name:e.target.value}:n)})}/></label><label className="min-w-0">Venue<Select value={draft.venueId} onChange={e=>change({...draft,venueId:e.target.value})}><option value="">Choose venue</option>{venues.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</Select></label><label className="min-w-0">Menu price per yield unit ($)<Input type="number" min="0" step="0.01" value={draft.menuPrice} onChange={e=>change({...draft,menuPrice:Number(e.target.value)})}/></label></div>
    {draft.nodes.map((node,index)=><section key={node.id} className="space-y-3 rounded border border-hairline p-4" aria-label={index===0?"Special recipe":`Temporary sub-recipe ${node.name}`}><div className="grid gap-3 sm:grid-cols-3"><label className="min-w-0">{index===0?"Dish":"Sub-recipe"}<Input value={node.name} onChange={e=>updateNode(index,{name:e.target.value})}/></label><label className="min-w-0">Batch yield<Input type="number" min="0.0001" step="any" value={node.yieldQty} onChange={e=>updateNode(index,{yieldQty:Number(e.target.value)})}/></label><label className="min-w-0">Yield unit<Input value={node.yieldUnit} onChange={e=>updateNode(index,{yieldUnit:e.target.value})}/></label></div>
    <ul>{node.lines.map(line=><li key={line.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline py-2"><span>{line.quantity} {line.unit}, {items.find(i=>line.kind==="ingredient"&&i.id===line.sourceId)?.name??all.find(n=>n.id===line.sourceId)?.name??"Unavailable"}</span><Button type="button" variant="secondary" onClick={()=>updateNode(index,{lines:node.lines.filter(l=>l.id!==line.id)})}>Remove</Button></li>)}</ul>
    <form className="grid gap-2 sm:grid-cols-4" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,fields=new FormData(form),selection=String(fields.get("source")??"");if(!selection)return;const kind=selection.startsWith("i:")?"ingredient":"recipe",sourceId=selection.slice(2);updateNode(index,{lines:[...node.lines,{id:crypto.randomUUID(),kind,sourceId,quantity:Number(fields.get("quantity")),unit:String(fields.get("unit"))}]});setSources(previous=>({...previous,[node.id]:""}));form.reset();}}><label className="min-w-0">Ingredient or recipe<ComboPicker ariaLabel="Ingredient or recipe" name="source" placeholder="Search ingredients or recipes…" valueId={sources[node.id]??""} selectOnTab options={[
      ...items.map(item=>({id:`i:${item.id}`,label:item.name,meta:`Ingredient, ${item.unit}`,keywords:`ingredient ${item.unit}`})),
      ...all.filter(recipe=>recipe.id!==node.id).map(recipe=>({id:`r:${recipe.id}`,label:recipe.name,meta:`${draft.nodes.some(n=>n.id===recipe.id)?"Sub-recipe":"Recipe"}, ${recipe.yieldQty} ${recipe.yieldUnit}`,keywords:`recipe ${recipe.yieldUnit}`})),
    ]} onSelect={option=>setSources(previous=>({...previous,[node.id]:option?.id??""}))}/></label><label className="min-w-0">Quantity<Input name="quantity" type="number" min="0.000001" step="any" defaultValue="1" required/></label><label className="min-w-0">Unit<Input name="unit" placeholder="oz, lb, qt, servings" required/></label><Button type="submit" disabled={!sources[node.id]}>Add to {index===0?"dish":"sub-recipe"}</Button></form>
    </section>)}
    <Button type="button" variant="secondary" onClick={()=>change({...draft,nodes:[...draft.nodes,{id:`temporary:${crypto.randomUUID()}`,name:`Sub-recipe ${draft.nodes.length}`,yieldQty:1,yieldUnit:"qt",lines:[]}]})}>Add temporary sub-recipe</Button><p className="text-sm text-zinc-500">Build sub-recipes above, then add them to the dish or another sub-recipe by the amount used. Save before leaving; prices recalculate from the current catalog when reopened.</p>
    <div className="flex gap-3"><Button type="button" disabled={busy||!specialCostingSchema.safeParse(draft).success} onClick={()=>void save()}>{busy?"Saving…":"Save costing"}</Button><Button type="button" variant="secondary" disabled={problems.length>0} onClick={()=>window.print()}>Print costing & ingredients</Button></div>
    <PromotePanel promoted={promoted??null} saved={id!=null&&revision!=null&&!dirty} promotion={promotion} busy={busy} onPromote={()=>void promote()}/><p role="status">{message|| (dirty?"Unsaved costing changes":"")}</p></fieldset>
    <h2 className="text-xl font-semibold">{draft.name}<span className="print:hidden">, </span><span className="hidden print:inline"> · </span>{venues.find(v=>v.id===draft.venueId)?.name??"Venue not selected"}</h2>
    {problems.length>0&&<div role="alert" className="rounded border border-watch-500 p-3">{problems.map(p=><p key={p}>{p}</p>)}</div>}
    {sheets.map(({node,costs})=><section key={node.id}><h3 className="text-lg font-semibold">{node.name}<span className="print:hidden">, </span><span className="hidden print:inline"> · </span>{node.yieldQty} {node.yieldUnit}</h3><RecipeCosting costs={costs}/></section>)}
  </div>;
}

function PromotePanel({promoted,saved,promotion,busy,onPromote}:{promoted:{id:string;name:string}|null;saved:boolean;promotion:ReturnType<typeof planSpecialPromotion>;busy:boolean;onPromote:()=>void}) {
  let body;
  if(promoted) body=<p className="mt-1">Promoted to the recipe <Link href={`/recipes/${promoted.id}`} className="text-action underline">{promoted.name}</Link>. Edit it there; this special stays as your private costing.</p>;
  else if(!saved) body=<p className="mt-1 text-zinc-600">Save the special first. Promotion uses the saved copy.</p>;
  else if(!promotion.ok) body=<div role="alert" className="mt-1 space-y-1 text-watch-800">{promotion.problems.map(p=><p key={p}>{p}</p>)}</div>;
  else {
    const count=promotion.recipes.length;
    body=<>
      <p className="mt-1 text-zinc-600">Creates {count} new {count===1?"recipe":"recipes"} in the shared catalog, under Specials. Catalog recipes it uses are linked as they are; nothing existing is changed.</p>
      <ul className="my-2 list-disc pl-5">{promotion.recipes.map(r=><li key={r.tempId}><strong>{r.name}</strong>, makes {r.yieldQty} {r.yieldUnit}, {r.items.length} {r.items.length===1?"ingredient":"ingredients"}{r.components.length?`, ${r.components.length} sub-${r.components.length===1?"recipe":"recipes"}`:""}{r.menuPrice!=null?`, menu price $${r.menuPrice.toFixed(2)}`:""}</li>)}</ul>
      <Button type="button" disabled={busy} onClick={onPromote}>{busy?"Working…":`Create ${count} ${count===1?"recipe":"recipes"}`}</Button>
    </>;
  }
  return <section aria-label="Promote to recipe" className="no-print rounded border border-hairline p-4 text-sm"><h2 className="font-semibold">Promote to recipe</h2>{body}</section>;
}
