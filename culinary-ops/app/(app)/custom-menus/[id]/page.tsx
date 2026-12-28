import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues } from "@/lib/venues/venue";
import { buildCustomMenuPlan, describeQuantity, formatMenuDate, ISSUE_TEXT, rawItemUnits, menuStyle, rowAllergenKeys, STYLE_TEXT, CUSTOM_MENU_STYLES, type CustomMenuRow } from "@/lib/menus/custom-menu";
import { dishValues } from "@/lib/menus/custom-menu-dish";
import { loadCustomMenu, loadCustomMenuIngredients } from "@/lib/menus/custom-menu-data";
import { buildRecipeTree } from "@/components/RecipeBuild";
import { allergenLabels } from "@/lib/recipes/allergens";
import { money, num, pct } from "@/lib/recipes/costing";
import { allowedUnitsFor, unitLabel, UNIT_OPTIONS } from "@/lib/recipes/units";
import { Button, Card, CardHeader, LinkButton, PageHeader, StatCard } from "@/components/ui";
import { CostIntegrityBanner } from "@/components/CostAudit";
import { InspectorLink } from "@/components/InspectorLink";
import { WorkspaceInspector } from "@/components/WorkspaceInspector";
import { CustomMenuForm, CustomMenuItemForm } from "../CustomMenuForms";
import { DishCostingRow } from "../DishCostingRow";
import { DishEditForm } from "../DishEditForm";
import { DishSavesProvider, DishSaveStatus } from "../DishSaves";
import { SectionMoves } from "../SectionMoves";
import { TicketTables, ticketMetrics } from "../TicketTables";
import { proposeMenu } from "../../proposals/actions";
import { deleteCustomMenu, duplicateCustomMenu, removeCustomMenuItem, setCustomMenuStyle } from "../actions";

const ALL_UNITS = UNIT_OPTIONS.flatMap((group) => group.units);

export default async function CustomMenuWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [{ menu, recipes }, venues, ingredients] = await Promise.all([loadCustomMenu(id), getVenues(), loadCustomMenuIngredients()]);
  if (!menu) notFound();
  const canEdit = hasRole(user, "MANAGER");
  const plan = buildCustomMenuPlan(menu, menu.items, recipes);
  const aLaCarte = plan.aLaCarte, ticket = plan.ticket, style = menuStyle(menu.style);
  const tree = buildRecipeTree(recipes);
  const recipeOptions = recipes.map((r) => ({ id: r.id, name: r.name, prodCode: r.prodCode, yieldQty: r.yieldQty, yieldUnit: r.yieldUnit }));
  const nextSortOrder = Math.max(-1, ...menu.items.map((item) => item.sortOrder)) + 1;
  const when = [formatMenuDate(menu.date) ?? "No date yet", menu.serviceTime, menu.venue?.name ?? "No venue"].filter(Boolean).join(" · ");
  const subtitle = aLaCarte
    ? `${when} · à la carte · ${menu.status.toLowerCase()}${menu.subtitle ? ` · ${menu.subtitle}` : ""}`
    : `${when} · ${menu.guestCount} guests${ticket ? " · ticketed" : ""} · ${menu.status.toLowerCase()}${menu.subtitle ? ` · ${menu.subtitle}` : ""}`;
  const needsGuests = !aLaCarte && plan.rows.some((row) => row.issue === "no-guests");
  const forecastRows = plan.rows.filter((row) => row.orders != null && row.orders > 0);

  // The dish cell: name, source, description, any problem, and the edit form.
  const dishCell = (row: CustomMenuRow) => <>
    {row.kind === "item"
      ? <InspectorLink kind="item" id={row.itemId ?? ""} className="font-medium text-ink hover:underline">{row.title}</InspectorLink>
      : <InspectorLink kind="recipe" id={row.recipeId ?? ""} className="font-medium text-ink hover:underline">{row.title}</InspectorLink>}
    {row.kind === "item" && <p className="text-xs text-zinc-500">Raw ingredient{row.menuTitle ? `: ${row.recipeName}` : ""}</p>}
    {row.kind === "recipe" && row.menuTitle && <p className="text-xs text-zinc-500">Recipe: {row.recipeName}</p>}
    {row.menuDescription && <p className="text-xs italic text-zinc-600">{row.menuDescription}</p>}
    {(() => { const keys = rowAllergenKeys(row, tree); return <p className="text-xs text-zinc-500">{keys == null ? "Allergens: —" : allergenLabels(keys) || "No allergens recorded"}</p>; })()}
    {row.issue && <p className="mt-1 text-xs font-medium text-watch-800">{row.issue === "no-guests" ? <>Set the guest count in <a href="#menu-details" className="underline">Menu details</a>, or give this dish a fixed total.</> : ISSUE_TEXT[row.issue]}</p>}
    {canEdit && <details className="mt-1"><summary className="cursor-pointer text-xs text-gold">{aLaCarte ? "Name, description & section" : "Edit dish"}</summary>
      <div className="mt-3 min-w-80">
        <DishEditForm id={row.id} saved={dishValues(row)} recipe={recipeOptions.find((option) => option.id === row.recipeId) ?? null} item={ingredients.find((option) => option.id === row.itemId) ?? null} guestCount={menu.guestCount} style={style} />
        <form action={removeCustomMenuItem} className="mt-3">
          <input type="hidden" name="id" value={row.id} /><input type="hidden" name="customMenuId" value={id} />
          <button className="text-xs text-safety-700">Remove from menu</button>
        </form>
      </div>
    </details>}
    {canEdit && !aLaCarte && <div className="mt-1"><DishSaveStatus id={row.id} /></div>}
  </>;

  const sectionNames = plan.sections.map((section) => section.name);
  const moves = (name: string) => canEdit && sectionNames.length > 1 && <SectionMoves customMenuId={id} section={name} first={name === sectionNames[0]} last={name === sectionNames.at(-1)} />;
  const sectionHeader = (name: string) => <CardHeader><div className="flex items-center justify-between gap-3"><span>{name}</span>{moves(name)}</div></CardHeader>;

  return <WorkspaceInspector><DishSavesProvider customMenuId={id} version={menu.updatedAt.getTime()} style={style} dishIds={menu.items.map((item) => item.id)}><div>
    <Link href="/custom-menus" className="mb-4 inline-block text-sm text-gold hover:underline">← Custom Menus</Link>
    <PageHeader title={menu.name} subtitle={subtitle} />

    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2">
        <LinkButton href={`/custom-menus/${id}/packet`} variant="gold">Print full packet (with costing)</LinkButton>
        <LinkButton href={`/custom-menus/${id}/packet?copy=kitchen`} variant="secondary">Print kitchen / client copy</LinkButton>
        {canEdit && <form action={proposeMenu}><input type="hidden" name="id" value={id} /><Button type="submit" variant="secondary">Propose this event</Button></form>}
      </div>
      {canEdit && <form action={setCustomMenuStyle} className="flex items-center gap-1 rounded-lg border border-hairline p-1 text-sm" aria-label="How this menu is sold">
        <input type="hidden" name="id" value={id} />
        {CUSTOM_MENU_STYLES.map((option) => <button key={option} name="style" value={option} aria-pressed={option === style}
          className={`rounded-md px-3 py-1.5 ${option === style ? "bg-primary/20 font-medium text-ink" : "text-zinc-500 hover:text-ink"}`}>{{ A_LA_CARTE: "À la carte", PER_GUEST: "Per guest", TICKETED: "Ticketed" }[option]}</button>)}
      </form>}
    </div>

    <CostIntegrityBanner scope="on this menu" unpriced={plan.priceGaps.unpriced} stale={plan.priceGaps.stale} unreviewed={plan.priceGaps.unreviewed} reviewStale={plan.priceGaps.reviewStale} />
    {plan.issueCount > 0 && <aside role="status" className="mb-4 rounded-lg border border-watch-300 bg-watch-50 p-3 text-sm text-watch-900">
      {needsGuests
        ? <><strong>This menu has 0 guests, so per-guest dishes can&apos;t be costed.</strong> Set the guest count in <a href="#menu-details" className="underline">Menu details</a>, or switch to <strong>À la carte</strong> above to cost each plate and price it on its own.</>
        : <><strong>{plan.issueCount} {plan.issueCount === 1 ? "dish needs" : "dishes need"} attention.</strong> {aLaCarte ? "They have no plate cost until fixed." : "They are left out of totals, recipes and the pull list until fixed."}</>}
    </aside>}

    {ticket && ticket.uncosted.length > 0 && plan.issueCount === 0 && <aside role="status" className="mb-4 rounded-lg border border-watch-300 bg-watch-50 p-3 text-sm text-watch-900">
      <strong>The ticket can&apos;t be priced yet.</strong> No cost per guest for {ticket.uncosted.join(", ")}. A fixed total needs the guest count in <a href="#menu-details" className="underline">Menu details</a>.
    </aside>}

    {ticket ? <>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">{ticketMetrics(ticket, menu).map((metric) => <StatCard key={metric.label} {...metric} />)}</div>
      {plan.rows.length === 0
        ? <Card className="mb-6 p-8 text-center text-zinc-500">Add what every guest gets first (relish tray, rolls, salad), then the entree and dessert choices, then any prepaid extras.</Card>
        : <Card className="mb-6 p-5"><TicketTables plan={plan} menu={menu} dish={dishCell} tableClass="atelier-table w-full text-left text-sm" numberClass="whitespace-nowrap text-right align-top tabular-nums" wrapClass="mb-6 overflow-x-auto" headingClass="mb-2 font-display text-xl text-ink" /></Card>}
      {canEdit && sectionNames.length > 1 && <Card className="mb-6">
        <CardHeader>Section order on the printed menu</CardHeader>
        <ol aria-label="Section order" className="divide-y divide-hairline">{sectionNames.map((name) => <li key={name} className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-ink"><span>{name}</span>{moves(name)}</li>)}</ol>
      </Card>}
    </> : aLaCarte ? <>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Dishes priced" value={`${plan.pricedDishes} of ${plan.rows.length}`} sub={plan.pricedDishes < plan.rows.length ? "Enter a menu price to see food cost %" : "Every dish has a price"} />
        <StatCard label="Average food cost" value={pct(plan.averageFcp)} sub={`Target ${pct(menu.targetFcp)} · plain average of priced dishes`} />
        <StatCard label="Over target" value={plan.pricedDishes ? `${plan.overTargetDishes} ${plan.overTargetDishes === 1 ? "dish" : "dishes"}` : "—"} sub={`Above ${pct(menu.targetFcp)} food cost`} />
        <StatCard label="Forecast food cost" value={forecastRows.length ? money(plan.totalCost) : "—"} sub={forecastRows.length ? `${plan.revenue != null ? `${money(plan.revenue)} sales` : "Price every forecast dish for sales"}${plan.fcp != null ? ` · ${pct(plan.fcp)}` : ""}` : "Add expected orders to forecast"} />
      </div>
      {plan.sections.length === 0 && <Card className="mb-6 p-8 text-center text-zinc-500">Add your first dish below. Its plate cost shows straight away.</Card>}
      {plan.sections.map((section) => <Card key={section.name} className="mb-6">
        {sectionHeader(section.name)}
        <div className="overflow-x-auto"><table className="atelier-table w-full text-left text-sm">
          <thead><tr>
            <th>Dish</th><th>Portion</th><th className="text-right">Plate cost</th><th>Menu price</th><th className="text-right">Food cost</th>
            <th className="text-right">Margin</th><th className="text-right" title="The price that puts this dish exactly at the target food cost">Price at {pct(menu.targetFcp)}</th><th>Expected orders</th>{canEdit && <th><span className="sr-only">Save status</span></th>}
          </tr></thead>
          <tbody>{section.rows.map((row) => <DishCostingRow key={row.id} targetFcp={menu.targetFcp} canEdit={canEdit} dish={{
            id: row.id, portionQty: row.portionQty, portionUnit: row.portionUnit || row.unit,
            units: row.kind === "recipe" ? allowedUnitsFor(row.yieldUnit) : row.item ? rawItemUnits(row.item, ALL_UNITS) : [],
            portionCost: row.portionCost, portionCostComplete: row.portionCostComplete,
            recipePrice: row.recipePrice, saved: dishValues(row),
          }}>{dishCell(row)}</DishCostingRow>)}</tbody>
        </table></div>
      </Card>)}
      <p className="-mt-3 mb-6 text-xs text-zinc-500">Plate cost is one portion at current ingredient prices, including sub-recipes. Food cost % = plate cost ÷ menu price. Price at target = plate cost ÷ target food cost. Expected orders are optional; they set the scaled recipes and pull list in the packet.</p>
    </> : <>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={plan.costComplete ? "Total food cost" : "Food cost estimate"} value={money(plan.totalCost)} sub={`${plan.completeDishes} of ${plan.rows.length} dishes fully costed`} />
        <StatCard label="Cost per guest" value={money(plan.costPerGuest)} sub={`${menu.guestCount} guests`} />
        <StatCard label="Price per guest" value={money(menu.pricePerGuest)} sub={menu.pricePerGuest ? `${money(plan.revenue)} total` : "Cost-only menu"} />
        <StatCard label="Food cost %" value={pct(plan.fcp)} sub={plan.costComplete || !menu.pricePerGuest ? `Target ${pct(menu.targetFcp)}${plan.overTarget ? " · over target" : ""}` : "Shown once every dish is fully costed"} />
      </div>
      {plan.sections.length === 0 && <Card className="mb-6 p-8 text-center text-zinc-500">Add your first recipe or sub-recipe below.</Card>}
      {plan.sections.map((section) => <Card key={section.name} className="mb-6">
        {sectionHeader(section.name)}
        <div className="overflow-x-auto"><table className="atelier-table w-full text-left text-sm">
          <thead><tr><th>Dish</th><th>Amount</th><th>Batches</th><th className="text-right">Plate cost</th><th className="text-right">Cost</th><th className="text-right">Per guest</th></tr></thead>
          <tbody>{section.rows.map((row) => <tr key={row.id}>
            <td className="min-w-72 align-top">{dishCell(row)}</td>
            <td className="align-top text-xs">{describeQuantity(row, menu.guestCount, num)}</td>
            <td className="whitespace-nowrap align-top font-mono text-xs">{row.issue ? "—" : row.kind === "item" ? "Purchased" : `${num(row.batches)} × ${num(row.yieldQty)} ${unitLabel(row.yieldUnit)}`}</td>
            <td className="whitespace-nowrap text-right align-top tabular-nums" title="One portion">{money(row.portionCost)}</td>
            <td className="whitespace-nowrap text-right align-top tabular-nums">{money(row.cost)}</td>
            <td className="whitespace-nowrap text-right align-top tabular-nums">{money(row.costPerGuest)}</td>
          </tr>)}</tbody>
        </table></div>
      </Card>)}
    </>}

    {canEdit && <Card className="mb-6 p-5">
      <h2 className="mb-1 font-display text-2xl italic text-ink">Add a dish</h2>
      <p className="mb-4 text-sm text-zinc-500">Any saved recipe or sub-recipe, or a raw ingredient you buy ready to serve (buns, chips, pickles). Need a new dish? <Link href="/recipes?new=1#new-recipe" className="text-gold underline">Create the recipe</Link>, then add it here.</p>
      <CustomMenuItemForm key={`${style}-${menu.items.length}`} customMenuId={id} recipes={recipeOptions} ingredients={ingredients} nextSortOrder={nextSortOrder} guestCount={menu.guestCount} style={style} />
    </Card>}

    {(menu.serviceNotes || menu.notes) && <Card className="mb-6 space-y-3 p-5 text-sm">
      {menu.serviceNotes && <p className="whitespace-pre-wrap"><strong>Service notes:</strong> {menu.serviceNotes}</p>}
      {menu.notes && <p className="whitespace-pre-wrap"><strong>Internal notes:</strong> {menu.notes}</p>}
    </Card>}

    {canEdit && <details id="menu-details" className="mb-6 scroll-mt-24" open={needsGuests}><summary className="cursor-pointer text-sm text-gold">Menu details{aLaCarte ? ", date & target food cost" : ticket ? ", guests & ticket price" : ", guests & pricing"}</summary>
      <Card className="mt-3 p-5"><CustomMenuForm key={menu.style} menu={menu} venues={venues} /></Card>
    </details>}
    {!canEdit && <p className="mb-6 text-xs text-zinc-500">{STYLE_TEXT[style].detail}</p>}

    {canEdit && <div className="flex flex-wrap items-start gap-6 border-t border-hairline pt-4 text-sm">
      <form action={duplicateCustomMenu}><input type="hidden" name="id" value={id} /><button className="text-gold underline">Duplicate this menu</button></form>
      <form action={deleteCustomMenu} className="flex items-center gap-2">
        <input type="hidden" name="id" value={id} />
        <label className="flex items-center gap-1 text-xs text-zinc-600"><input type="checkbox" name="confirm" value="delete" required /> Confirm</label>
        <button className="text-safety-700 underline">Delete menu</button>
      </form>
    </div>}
  </div></DishSavesProvider></WorkspaceInspector>;
}
