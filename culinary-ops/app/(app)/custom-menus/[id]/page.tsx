import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues } from "@/lib/venues/venue";
import { buildCustomMenuPlan, describeQuantity, formatMenuDate, ISSUE_TEXT, menuStyle, rowAllergenKeys, STYLE_TEXT, CUSTOM_MENU_STYLES } from "@/lib/menus/custom-menu";
import { readRecap, recapReady } from "@/lib/menus/custom-menu-recap";
import { dishValues } from "@/lib/menus/custom-menu-dish";
import { loadCustomMenu, loadCustomMenuIngredients } from "@/lib/menus/custom-menu-data";
import { buildRecipeTree } from "@/components/RecipeBuild";
import { allergenLabels } from "@/lib/recipes/allergens";
import { loadLikelyMissing, NOT_VERIFIED, tagsNeeded, uniqueMissing } from "@/lib/recipes/likely-missing-data";
import { money, num, pct } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { Button, LinkButton, Notice, PageHeader, StatCard, TableScroll, TwoPane } from "@/components/ui";
import { CostIntegrityBanner } from "@/components/CostAudit";
import { WorkspaceInspector } from "@/components/WorkspaceInspector";
import { CustomMenuForm, CustomMenuItemForm } from "../CustomMenuForms";
import { DishSavesProvider } from "../DishSaves";
import { DishPick, EventBoard, EventFigures, EventPanel, EventTable, MissingAllergens, type EventDish } from "../EventBoard";
import { SectionMoves } from "../SectionMoves";
import { TicketTables, ticketMetrics } from "../TicketTables";
import { proposeMenu } from "../../proposals/actions";
import { deleteCustomMenu, duplicateCustomMenu, setCustomMenuStyle } from "../actions";

export default async function CustomMenuWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [{ menu, recipes }, venues, ingredients] = await Promise.all([loadCustomMenu(id), getVenues(), loadCustomMenuIngredients()]);
  if (!menu) notFound();
  const canEdit = hasRole(user, "MANAGER");
  const plan = buildCustomMenuPlan(menu, menu.items, recipes);
  const aLaCarte = plan.aLaCarte, ticket = plan.ticket, style = menuStyle(menu.style);
  const hasRecap = readRecap(menu.recap) != null;
  const tree = buildRecipeTree(recipes);
  const missingFor = await loadLikelyMissing(plan.rows);
  const recipeOptions = recipes.map((r) => ({ id: r.id, name: r.name, prodCode: r.prodCode, yieldQty: r.yieldQty, yieldUnit: r.yieldUnit }));
  const nextSortOrder = Math.max(-1, ...menu.items.map((item) => item.sortOrder)) + 1;
  const needsGuests = !aLaCarte && plan.rows.some((row) => row.issue === "no-guests");
  const perTicket = new Map(ticket ? [...ticket.included.map((line) => [line.row.id, line.perTicket] as const), ...ticket.groups.flatMap((group) => group.choices.map((choice) => [choice.row.id, choice.row.portionCost] as const))] : []);
  const missing = new Map(plan.rows.map((row) => [row.id, missingFor(row)]));

  const dishes: EventDish[] = plan.sections.flatMap((section) => section.rows.map((row) => {
    const keys = rowAllergenKeys(row, tree);
    return {
      id: row.id, title: row.title, section: section.name, kind: row.kind, refId: (row.kind === "item" ? row.itemId : row.recipeId) ?? "",
      source: row.kind === "item" || row.menuTitle ? row.recipeName : null, description: row.menuDescription,
      allergens: missing.get(row.id)?.length ? `${keys?.length ? `${allergenLabels(keys)}. ` : ""}${NOT_VERIFIED}` : allergenLabels(keys ?? []) || NOT_VERIFIED,
      needs: tagsNeeded(missing.get(row.id) ?? []), issue: row.issue ? ISSUE_TEXT[row.issue] : null,
      portionQty: row.portionQty, portionUnit: row.portionUnit || row.unit, portionCost: row.portionCost, portionComplete: row.portionCostComplete, recipePrice: row.recipePrice,
      guestCost: aLaCarte ? null : ticket ? perTicket.get(row.id) ?? null : row.costPerGuest,
      amount: aLaCarte || row.issue ? null : describeQuantity(row, menu.guestCount, num),
      batches: aLaCarte || row.issue ? null : row.kind === "item" ? "Purchased" : `${num(row.batches)} × ${num(row.yieldQty)} ${unitLabel(row.yieldUnit)}`,
      cost: aLaCarte ? null : money(row.cost), saved: dishValues(row),
      recipe: recipeOptions.find((option) => option.id === row.recipeId) ?? null, item: ingredients.find((option) => option.id === row.itemId) ?? null,
    };
  }));

  const sectionNames = plan.sections.map((section) => section.name);
  const moves = (name: string) => canEdit && sectionNames.length > 1 && <SectionMoves customMenuId={id} section={name} first={name === sectionNames[0]} last={name === sectionNames.at(-1)} />;
  const when = [formatMenuDate(menu.date) ?? "No date yet", menu.serviceTime].filter(Boolean).join(", ");

  return <WorkspaceInspector><DishSavesProvider customMenuId={id} version={menu.updatedAt.getTime()} style={style} dishIds={menu.items.map((item) => item.id)}>
  <EventBoard menu={{ id, style, targetFcp: menu.targetFcp, guestCount: menu.guestCount, pricePerGuest: menu.pricePerGuest }} dishes={dishes} canEdit={canEdit}>
  <TwoPane panelLabel="What sells and what it earns" panel={plan.rows.length ? <EventPanel guestCost={ticket ? ticket.highCost : plan.costPerGuest} complete={ticket ? ticket.complete : plan.costComplete} /> : <p className="text-muted">Add a dish and its numbers show here.</p>}>
    <PageHeader title={menu.name} context={[when, menu.venue?.name ?? "No venue", !aLaCarte && `${num(menu.guestCount)} guests`, { DRAFT: "Draft", CONFIRMED: "Confirmed", COMPLETE: "Complete", ARCHIVED: "Archived" }[menu.status] ?? menu.status.toLowerCase(), menu.subtitle]}
      action={<LinkButton href={`/custom-menus/${id}/packet?copy=kitchen`}>Print kitchen packet</LinkButton>} />

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2">
        <LinkButton href={`/custom-menus/${id}/packet`} variant="secondary">Print packet with costing</LinkButton>
        {(hasRecap || (canEdit && recapReady(menu) && plan.rows.length > 0)) && <LinkButton href={`/custom-menus/${id}/recap`} variant="secondary">{hasRecap ? "View recap" : "Enter results"}</LinkButton>}
        {canEdit && <form action={proposeMenu}><input type="hidden" name="id" value={id} /><Button type="submit" variant="secondary">Propose this event</Button></form>}
      </div>
      {canEdit && <form action={setCustomMenuStyle} className="inline-flex max-w-full overflow-x-auto rounded-[9px] bg-control p-[3px]" aria-label="How this menu is sold">
        <input type="hidden" name="id" value={id} />
        {CUSTOM_MENU_STYLES.map((option) => <button key={option} name="style" value={option} aria-pressed={option === style}
          className={`min-h-10 whitespace-nowrap rounded-[7px] px-3.5 text-[15px] font-medium focus-visible:-outline-offset-2 ${option === style ? "bg-surface text-brand" : "text-muted hover:text-ink"}`}>{{ A_LA_CARTE: "À la carte", PER_GUEST: "Per guest", TICKETED: "Ticketed" }[option]}</button>)}
      </form>}
    </div>

    <MissingAllergens rows={uniqueMissing([...missing.values()].flat())} canEdit={canEdit} />
    {plan.issueCount > 0 && <Notice kind="warn" className="mt-4" title={needsGuests ? "This menu has 0 guests, so per-guest dishes can’t be costed." : `${plan.issueCount} ${plan.issueCount === 1 ? "dish needs" : "dishes need"} attention.`}>
      {needsGuests ? <>Set the guest count in <a href="#menu-details" className="text-data underline underline-offset-4">Menu details</a>, or switch to À la carte above to cost each plate and price it on its own.</>
        : aLaCarte ? "They have no plate cost until fixed." : "They are left out of totals, recipes and the pull list until fixed."}
    </Notice>}
    {ticket && ticket.uncosted.length > 0 && plan.issueCount === 0 && <Notice kind="warn" className="mt-4" title="The ticket can’t be priced yet.">
      No cost per guest for {ticket.uncosted.join(", ")}. A fixed total needs the guest count in <a href="#menu-details" className="text-data underline underline-offset-4">Menu details</a>.
    </Notice>}

    {ticket ? <>
      <div className="my-6 grid grid-cols-2 gap-x-6 gap-y-5">{ticketMetrics(ticket, menu).map((metric) => <StatCard key={metric.label} {...metric} />)}</div>
      {plan.rows.length === 0
        ? <p className="border-t border-line py-6 text-muted">Add what every guest gets first (relish tray, rolls, salad), then the entree and dessert choices, then any prepaid extras.</p>
        : <TicketTables plan={plan} menu={menu} dish={(row) => <DishPick id={row.id} />} tableClass="event-table w-full min-w-[640px] text-left text-sm" numberClass="whitespace-nowrap text-right align-top" wrapClass="mb-6 overflow-x-auto" headingClass="mb-1 text-lg font-semibold tracking-[-0.02em]" />}
      {canEdit && sectionNames.length > 1 && <section className="mt-6">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">Section order on the printed menu</h2>
        <ol aria-label="Section order" className="mt-2">{sectionNames.map((name) => <li key={name} className="flex items-center justify-between gap-3 border-t border-line py-1.5"><span>{name}</span>{moves(name)}</li>)}</ol>
      </section>}
    </> : aLaCarte ? <><EventFigures /><EventTable sections={sectionNames} /></> : <>
      <div className="my-6 grid grid-cols-2 gap-x-6 gap-y-5">
        <StatCard label={plan.costComplete ? "Total food cost" : "Food cost estimate"} value={money(plan.totalCost)} sub={`${plan.completeDishes} of ${plan.rows.length} dishes fully costed`} />
        <StatCard label="Cost per guest" value={money(plan.costPerGuest)} sub={`${num(menu.guestCount)} guests`} />
        <StatCard label="Price per guest" value={menu.pricePerGuest ? money(menu.pricePerGuest) : "Not set"} sub={menu.pricePerGuest ? `${money(plan.revenue)} total` : "Cost-only menu"} />
        <StatCard label="Food cost %" value={plan.fcp == null ? "Not yet" : pct(plan.fcp)} sub={plan.costComplete || !menu.pricePerGuest ? `Target ${pct(menu.targetFcp)}${plan.overTarget ? ", over target" : ""}` : "Shown once every dish is fully costed"} />
      </div>
      {plan.sections.length === 0 ? <p className="border-t border-line py-6 text-muted">Add your first recipe or sub-recipe below.</p> : <TableScroll aria-label="Dishes"><table className="event-table w-full min-w-[640px] text-sm">
        <thead><tr><th scope="col" className="w-[28%] text-left">Dish</th><th scope="col" className="text-left">Amount</th><th scope="col">Batches</th><th scope="col">Plate cost</th><th scope="col">Cost</th><th scope="col">Per guest</th></tr></thead>
        {plan.sections.map((section) => <tbody key={section.name}>
          <tr className="event-section"><th scope="rowgroup" colSpan={6}><span className="flex items-center justify-between gap-3"><span>{section.name}</span>{moves(section.name)}</span></th></tr>
          {section.rows.map((row) => <tr key={row.id}>
            <th scope="row"><DishPick id={row.id} /></th>
            <td className="text-left">{describeQuantity(row, menu.guestCount, num)}</td>
            <td>{row.issue ? "Not set" : row.kind === "item" ? "Purchased" : `${num(row.batches)} × ${num(row.yieldQty)} ${unitLabel(row.yieldUnit)}`}</td>
            <td>{money(row.portionCost)}</td><td>{money(row.cost)}{row.cost != null && !row.costComplete && <span className="block text-[13px] text-warn">Estimate</span>}</td><td>{money(row.costPerGuest)}</td>
          </tr>)}
        </tbody>)}
      </table></TableScroll>}
    </>}
    {aLaCarte && plan.rows.length > 0 && <p className="mt-3 text-[13px] text-muted">Cost is one portion at current ingredient prices, including sub-recipes. Margin is for every expected order. Expected orders also set the scaled recipes and pull list in the packet.</p>}
    <div className="mt-6"><CostIntegrityBanner scope="on this menu" unpriced={plan.priceGaps.unpriced} stale={plan.priceGaps.stale} unreviewed={plan.priceGaps.unreviewed} reviewStale={plan.priceGaps.reviewStale} /></div>

    {canEdit && <section className="mb-8 mt-8 border-t border-line pt-6">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">Add a dish</h2>
      <p className="mb-4 mt-1 text-sm text-muted">Any saved recipe or sub-recipe, or a raw ingredient you buy ready to serve (buns, chips, pickles). Need a new dish? <Link href="/recipes?new=1#new-recipe" className="text-data underline underline-offset-4">Create the recipe</Link>, then add it here.</p>
      <CustomMenuItemForm key={`${style}-${menu.items.length}`} customMenuId={id} recipes={recipeOptions} ingredients={ingredients} nextSortOrder={nextSortOrder} guestCount={menu.guestCount} style={style} />
    </section>}

    {(menu.serviceNotes || menu.notes) && <div className="mb-6 space-y-3 border-t border-line pt-5 text-[15px]">
      {menu.serviceNotes && <p className="whitespace-pre-wrap"><strong>Service notes:</strong> {menu.serviceNotes}</p>}
      {menu.notes && <p className="whitespace-pre-wrap"><strong>Internal notes:</strong> {menu.notes}</p>}
    </div>}

    {canEdit && <details id="menu-details" className="mb-6 scroll-mt-24" open={needsGuests}><summary className="cursor-pointer text-[15px] text-data">Menu details{aLaCarte ? ", date & target food cost" : ticket ? ", guests & ticket price" : ", guests & pricing"}</summary>
      <div className="mt-3 rounded-xl border border-line-strong p-5"><CustomMenuForm key={menu.style} menu={menu} venues={venues} /></div>
    </details>}
    {!canEdit && <p className="mb-6 text-[13px] text-muted">{STYLE_TEXT[style].detail}</p>}

    {canEdit && <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-5 text-[15px]">
      <form action={duplicateCustomMenu}><input type="hidden" name="id" value={id} /><button className="min-h-11 text-data underline underline-offset-4">Duplicate this menu</button></form>
      <form action={deleteCustomMenu} className="flex items-center gap-3">
        <input type="hidden" name="id" value={id} />
        <label className="flex min-h-11 items-center gap-1.5 text-muted"><input type="checkbox" name="confirm" value="delete" required /> Confirm</label>
        <button className="min-h-11 text-danger underline underline-offset-4">Delete menu</button>
      </form>
    </div>}
  </TwoPane></EventBoard></DishSavesProvider></WorkspaceInspector>;
}
