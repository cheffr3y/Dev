import type { ReactNode } from "react";
import { describeQuantity, type CustomMenuPlan, type CustomMenuRow, type TicketPlan } from "@/lib/menus/custom-menu";
import { money, num, pct } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";

// A ticketed dinner's costing, shared by the menu page and the printed packet:
// what every ticket includes, what each pick does to the ticket, and extras.

type Menu = { guestCount: number; pricePerGuest: number | null; targetFcp: number };

// The numbers that answer "what do I charge?", in the order they matter.
export function ticketMetrics(ticket: TicketPlan, menu: Menu) {
  const estimate = ticket.complete ? "" : " (estimate)";
  const blocked = ticket.uncosted.length > 0;
  const range = ticket.highCost != null && ticket.lowCost != null && ticket.highCost - ticket.lowCost > 0.005;
  return [
    { label: `Charge at least${estimate}`, value: ticket.suggestedPrice != null ? `$${ticket.suggestedPrice}` : "—",
      sub: ticket.suggestedPrice != null ? `Per person, for ${pct(menu.targetFcp)} food cost on the costliest picks` : blocked ? "Shown once every ticket dish is costed" : "Add dishes to price the ticket" },
    { label: `Food cost per ticket${estimate}`, value: money(ticket.highCost),
      sub: range ? `Costliest picks. Cheapest picks: ${money(ticket.lowCost)}` : "Included dishes plus picks" },
    { label: "Your ticket price", value: money(menu.pricePerGuest),
      sub: ticket.highFcp != null && ticket.complete
        ? `${pct(ticket.highFcp)} food cost at most${ticket.highFcp > menu.targetFcp ? " · over target" : ""}`
        : menu.pricePerGuest ? "Food cost % shown once every ticket dish is fully costed" : "Not set yet" },
    { label: "Expected food cost %", value: ticket.complete ? pct(ticket.mixFcp) : "—",
      sub: ticket.picksMatch && ticket.groups.length > 0 ? `${money(ticket.mixCost)} average per ticket at the picks entered` : "Shown once picks add up to the guest count" },
  ];
}

export function TicketTables({ plan, menu, dish, tableClass, numberClass, wrapClass, headingClass }: {
  plan: CustomMenuPlan; menu: Menu; dish: (row: CustomMenuRow) => ReactNode;
  tableClass: string; numberClass: string; wrapClass: string; headingClass: string;
}) {
  const ticket = plan.ticket;
  if (!ticket) return null;
  const target = pct(menu.targetFcp);
  const cost = (row: CustomMenuRow) => <>{money(row.portionCost)}{row.portionCost != null && !row.portionCostComplete && <span className="block text-xs text-watch-800">Estimate</span>}</>;
  const portion = (row: CustomMenuRow) => row.portionQty ? `${num(row.portionQty)} ${unitLabel(row.portionUnit || row.yieldUnit)}` : "—";
  const fcp = (value: number | null, complete: boolean) => value == null ? "—" : !complete ? "Estimate" : <>{pct(value)}{value > menu.targetFcp && <span className="block text-xs text-safety-700">Over target</span>}</>;

  return <>
    {ticket.included.length > 0 && <section>
      <h3 className={headingClass}>Included with every ticket</h3>
      <div className={wrapClass}><table className={tableClass} aria-label="Included with every ticket">
        <thead><tr><th scope="col">Dish</th><th scope="col">Amount</th><th scope="col" className={numberClass}>Cost per ticket</th></tr></thead>
        <tbody>{ticket.included.map(({ row, perTicket }) => <tr key={row.id}>
          <td className="align-top">{dish(row)}</td>
          <td className="align-top text-xs">{row.mode === "per-guest" && menu.guestCount <= 0 ? `${portion(row)} per guest` : describeQuantity(row, menu.guestCount, num)}</td>
          <td className={numberClass}>{money(perTicket)}{perTicket != null && !row.costComplete && <span className="block text-xs text-watch-800">Estimate</span>}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Included, per ticket</th><td className={numberClass}><strong>{money(ticket.includedCost)}</strong></td></tr></tfoot>
      </table></div>
    </section>}

    {ticket.groups.map((group) => <section key={group.section}>
      <h3 className={headingClass}>{group.section} · guest picks one</h3>
      <div className={wrapClass}><table className={tableClass} aria-label={`${group.section} choices`}>
        <thead><tr>
          <th scope="col">Dish</th><th scope="col">Portion</th><th scope="col" className={numberClass}>Plate cost</th><th scope="col" className={numberClass}>Whole ticket costs</th>
          <th scope="col" className={numberClass}>Ticket price at {target}</th><th scope="col" className={numberClass}>Food cost %</th><th scope="col" className={numberClass}>Left after food</th><th scope="col" className={numberClass}>Picks</th>
        </tr></thead>
        <tbody>{group.choices.map((choice) => <tr key={choice.row.id}>
          <td className="align-top">{dish(choice.row)}</td>
          <td className="align-top text-xs">{portion(choice.row)}</td>
          <td className={numberClass}>{cost(choice.row)}</td>
          <td className={numberClass}>{money(choice.ticketCost)}</td>
          <td className={numberClass}>{money(choice.priceAtTarget)}</td>
          <td className={numberClass}>{fcp(choice.fcp, ticket.complete)}</td>
          <td className={numberClass}>{money(choice.margin)}</td>
          <td className={numberClass}>{choice.row.orders != null ? num(choice.row.orders) : "—"}</td>
        </tr>)}</tbody>
      </table></div>
      {group.picked > 0 && group.picked !== menu.guestCount && <p className="mt-1 text-xs text-watch-800">{num(group.picked)} picks entered for {num(menu.guestCount)} guests.</p>}
    </section>)}

    {ticket.extras.length > 0 && <section>
      <h3 className={headingClass}>Prepaid extras</h3>
      <div className={wrapClass}><table className={tableClass} aria-label="Prepaid extras">
        <thead><tr>
          <th scope="col">Extra</th><th scope="col">Portion</th><th scope="col" className={numberClass}>Cost</th><th scope="col" className={numberClass}>Price</th>
          <th scope="col" className={numberClass}>Food cost %</th><th scope="col" className={numberClass}>Left after food</th><th scope="col" className={numberClass}>Price at {target}</th><th scope="col" className={numberClass}>Sold</th>
        </tr></thead>
        <tbody>{ticket.extras.map((row) => <tr key={row.id}>
          <td className="align-top">{dish(row)}</td>
          <td className="align-top text-xs">{portion(row)}</td>
          <td className={numberClass}>{cost(row)}</td>
          <td className={numberClass}>{money(row.price)}{row.priceSource === "recipe" && <span className="block text-xs text-zinc-500">Recipe price</span>}</td>
          <td className={numberClass}>{fcp(row.fcp, row.portionCostComplete)}</td>
          <td className={numberClass}>{money(row.margin)}</td>
          <td className={numberClass}>{money(row.priceAtTarget)}</td>
          <td className={numberClass}>{row.orders != null ? num(row.orders) : "—"}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}

    <p className="mt-3 text-xs text-zinc-600">
      {ticket.ticketSales != null && <>Ticket sales: {money(ticket.ticketSales)} at {num(menu.guestCount)} guests. </>}
      {ticket.extras.some((row) => (row.orders ?? 0) > 0) && <>Extras sold: {ticket.extrasSales != null ? money(ticket.extrasSales) : "price every sold extra"}, food cost {money(ticket.extrasCost)}. </>}
      &ldquo;Whole ticket costs&rdquo; is everything included, plus that dish, plus the costliest option in any other choice. Food cost only: labor, drinks, decor, ticket fees, tax and gratuity are not in these prices.
    </p>
  </>;
}
