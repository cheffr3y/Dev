import type { ReactNode } from "react";
import type { BriefDish, MenuBrief } from "@/lib/proposals/menu-brief";
import { money, pct } from "@/lib/recipes/costing";

// The linked menu with its margins at the proposal's ticket price: used in the editor, the
// executive brief and the full decision pack.
export function MenuMargins({ menu, price }: { menu: MenuBrief; price: number | null }) {
  const num = "whitespace-nowrap py-1 pl-3 text-right align-top tabular-nums";
  const name = (d: BriefDish) => <td className="py-1 align-top"><span className="font-medium text-ink">{d.title}</span>{d.description && <span className="block text-xs italic text-zinc-600">{d.description}</span>}</td>;
  const cost = (value: number | null, complete: boolean) => <>{money(value)}{value != null && !complete && <span className="block text-xs text-watch-800">Estimate</span>}</>;
  const share = (value: number | null, against: number | null, complete: boolean) => {
    if (value == null || !against || !complete) return "—";
    const fcp = (value / against) * 100;
    return <>{pct(fcp)}{fcp > menu.targetFcp && <span className="block text-xs text-safety-700">Over {pct(menu.targetFcp)} target</span>}</>;
  };
  const left = (value: number | null, against: number | null) => value != null && against ? money(against - value) : "—";
  const table = (label: string, heads: string[], rows: ReactNode) => <table className="w-full text-left text-sm" aria-label={label}>
    <thead><tr className="border-b border-zinc-300 text-xs text-zinc-600">{heads.map((h, i) => <th key={h} scope="col" className={i ? "py-1 pl-3 text-right font-medium" : "py-1 font-medium"}>{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-zinc-200">{rows}</tbody>
  </table>;

  if (!menu.sections.length) return <p className="text-sm text-zinc-600">No dishes on this menu yet.</p>;
  const allComplete = (role: string) => menu.sections.filter((s) => s.role === role).every((s) => s.dishes.every((d) => d.complete));
  const ticketComplete = allComplete("INCLUDED") && allComplete("CHOICE");
  return <div className="space-y-4">{menu.sections.map((section) => <section key={`${section.role}-${section.name}`} className="break-inside-avoid">
    <h3 className="mb-1 text-sm font-semibold text-ink">{section.name}{section.role === "CHOICE" ? " · guest picks one" : section.role === "INCLUDED" ? " · included" : ""}</h3>
    <div className="overflow-x-auto">
      {section.role === "INCLUDED" && table(section.name, ["Dish", "Food cost per guest"], section.dishes.map((d) => <tr key={d.id}>{name(d)}<td className={num}>{cost(d.cost, d.complete)}</td></tr>))}
      {section.role === "CHOICE" && table(section.name, ["Dish", "Plate cost", "Whole dinner costs", "Food cost %", "Left per guest"], section.dishes.map((d) => <tr key={d.id}>{name(d)}
        <td className={num}>{cost(d.cost, d.complete)}</td><td className={num}>{cost(d.guestCost, ticketComplete)}</td><td className={num}>{share(d.guestCost, price, ticketComplete)}</td><td className={num}>{left(d.guestCost, price)}</td></tr>))}
      {(section.role === "EXTRA" || section.role === "PRICED") && table(section.name, ["Dish", "Plate cost", "Price", "Food cost %", "Left per sale"], section.dishes.map((d) => <tr key={d.id}>{name(d)}
        <td className={num}>{cost(d.cost, d.complete)}</td><td className={num}>{money(d.price)}</td><td className={num}>{share(d.cost, d.price, d.complete)}</td><td className={num}>{left(d.cost, d.price)}</td></tr>))}
    </div>
  </section>)}
  {menu.sections.some((s) => s.role === "CHOICE") && <p className="text-xs text-zinc-600">&ldquo;Whole dinner costs&rdquo; is everything included, plus that dish, plus the costliest option in any other choice. Food only.</p>}
  </div>;
}
