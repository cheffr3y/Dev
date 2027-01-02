# Custom Menus

**Custom Menus** (Culinary & Events → Custom Menus, `/custom-menus`) hold one-off
menus built for a single occasion: an internal BBQ, a pop-up, a tasting. Each
menu lives on its own page and prints one packet to send.

## Three ways to cost a menu

Pick one when you create the menu; switch any time with the **À la carte /
Per guest / Ticketed** toggle at the top of the menu page. Switching keeps every amount
and price as entered.

- **À la carte** (new menus start here): a limited or pop-up menu where each
  dish has its own price. Every dish shows its **plate cost** (one portion) as
  soon as it is added; no guest count needed. Type a **menu price** in the row
  and food cost %, margin and the **price at target** (plate cost ÷ target food
  cost) update as you type; the row
  saves when you leave it. A dish with no price of its
  own uses the recipe's saved menu price when the portion converts to the
  recipe's yield unit. **Expected orders** are optional: they set the scaled
  recipes, pull list, Production purchasing and the forecast food cost and
  sales. A dish without them is costed per plate but left out of prep.
- **Ticketed dinner**: one ticket price with a choice of courses. See below.
- **Per guest** (banquet): the original model below. Each dish is
  guests × portion, or a fixed total; the menu has one price per guest. Dishes
  also show their plate cost.

## Section order

Sections follow the courses (Passed, Starters, Mains, Sides, Sauces &
Condiments, Bread, Dessert, Beverages), then any names of your own. "Main" and
"Mains" are one section. Use the ↑ and ↓ buttons to change the order; the
screen, packet and proposal all follow it.

## Build a ticketed dinner

For a supper club or holiday dinner sold by the ticket. Mark each dish:

- **Included**: every guest gets it (relish tray, rolls, butter, salad). Use a
  portion per guest, or a fixed total (12 trays) shared across the guest count.
- **Guest picks one**: one pick per guest from the choices in the same
  *section*, so give every entree the same section name and every dessert its
  own. Number of guests picking it is optional.
- **Prepaid extra**: sold on top of the ticket at its own price. Extras never
  change the ticket price.

**Charge at least** = (included dishes + the costliest option in every choice
section) ÷ target food cost, rounded up to a whole dollar. No combination a
guest can pick runs over target at that price. It needs no guest count unless
an included dish uses a fixed total. If any ticket dish can't be costed the
price stays blank, because that dish could be the costliest. **Whole ticket
costs** on each choice shows what that pick does to the ticket.

Enter picks and extras sold as tickets sell. They set the scaled recipes, pull
list and Production purchasing. Once each choice section's picks add up to the
guest count, **Expected food cost %** shows the real mix. A linked Event
Proposal uses the costliest ticket as its food cost per guest.

Prices cover food cost only: no labor, drinks, ticket fees, tax or gratuity.

## Build a per-guest menu

1. **New custom menu**: name, optional subtitle, date, service time and venue,
   guest count, optional price per guest, target food cost %, and notes.
   - *Service notes* print on every copy.
   - *Internal notes* print on the full (costed) copy only.
2. **Add a dish**: pick any saved recipe or sub-recipe (a sauce or rub can be
   served on its own). For each dish set either:
   - **Portion per guest**: e.g. 8 oz brisket × 120 guests; or
   - **Fixed total**: e.g. 2 gal BBQ sauce. A fixed total replaces the
     per-guest amount.
   Units are limited to the recipe's own family (weight, volume or count) so
   an amount always converts to the recipe yield.
3. Optional **menu title** and **menu description** print on the menu page.
   Sections (Mains, Sides, Sauces & Condiments, …) order the menu.

**+ Raw ingredient** adds something bought ready to serve (buns, chips, pickles)
straight from Ingredients. It costs exactly as it would inside a recipe: a
case price converts to pieces once the ingredient's pack size (e.g. 96 each)
or each weight has been applied under **Apply reviewed measurements**. Until
then it can only be measured in its purchase unit. Its allergen tags, cost and
pull-list quantity carry into the packet. It has no scaled recipe card; the
packet lists it under *Purchased items*.

Need a dish that doesn't exist yet? Create it as a normal recipe first, then add
it. Custom Menus do not hold temporary recipes.

A dish that can't be costed (no portion, no guests, a unit that doesn't
convert, or a recipe without a usable yield) is flagged and left out of the
totals, the scaled recipes and the pull list. The app never guesses.

**Duplicate this menu** copies the dishes to a new draft without a date, for
recurring one-offs.

## The packet

Two copies of the same packet. Use the browser's **Print / Save as PDF** to
make the file to send.

| Section | Full packet | Kitchen / client copy |
| --- | --- | --- |
| Cover and menu with descriptions and allergens | ✓ | ✓ |
| Costing rollup: total, per guest, food cost %, share by dish | ✓ | — |
| Allergen grid (dish × major allergens, plus other tags) | ✓ | ✓ |
| Scaled recipes; shared sub-recipes printed once, up front | ✓ | ✓ |
| Ingredient pull list | ✓ | ✓ |
| Internal notes | ✓ | — |

The kitchen / client copy contains no dollar amounts.

## After the event: the recap

An à la carte menu dated today or earlier (or marked Complete) gets an **Enter results** button. Type
what each dish sold, from the Toast item sales report. Nothing is imported from Toast.

- **Sold**: plates sold. Blank means not entered yet; type 0 for a dish that sold none. The totals
  wait until every dish has a count.
- **Net sales** (optional): use Toast's figure when there were comps or discounts. Left blank, sales
  are sold × menu price.
- **Added that night**: anything that sold but wasn't on the menu (a side of fries, a dessert). Give
  it a name, a count and a price or net sales. It is stored in the recap only: no recipe, ingredient
  or menu line is created, and the projection doesn't change. Plate cost is optional; without it the
  item counts in sales but is left out of food cost and margin, and the recap says so.
- **Guests served** and **notes for the team** are optional. The notes print; the menu's internal
  notes never do.

The first save **locks the projection**: expected orders, prices and plate costs as they stood. Later
invoices and menu edits don't change a recap. **Update from menu** relocks on purpose, for example
after fixing a recipe cost, and keeps the counts already entered.

The recap prints to one document for the executive team. Page one has sales, gross margin, food cost
and orders against projection, a summary, and two charts: what sold against what it earned, and where
margin beat or missed projection. Page two lists every dish. The charts wait until every dish has a count. Food cost is *recipe* cost (sold × plate cost), not a count of
what was bought, wasted or comped off the books. Labor is not included.

Per-guest and ticketed events use the reconciliation on a linked Event Proposal instead.

## Calculations

- Dish amount = guests × portion, or the fixed total; converted to the recipe's
  yield unit to give batches.
- Cost = batches × the recipe's fully loaded batch cost, including nested
  sub-recipes, from **current** ingredient prices. Reprint after price changes.
- Food cost % = total food cost ÷ (price per guest × guests), shown only when a
  price per guest is entered.
- À la carte: plate cost = one portion's cost; food cost % = plate cost ÷ menu
  price; the menu's average food cost is the plain average of priced dishes.
  Forecast food cost = Σ expected orders × plate cost, with sales from the same
  dishes' prices.
- Allergens are inherited from recipe tags, ingredient tags and sub-recipes.
  Verify labels and cross-contact before sharing with guests.

## Access and deployment

Everyone signed in can view and print. Managers and admins create, edit,
duplicate and delete; these writes check the account's current role in the
database.

Apply migration `20270101000000_custom_menu_recap` (results after the event; additive, empty means
none yet). Earlier: `20261228000000_custom_menu_section_order` (the chef's own
section order; additive, empty means course order). Earlier: `20261226000000_custom_menu_ticketed` (how each dish is sold on
a ticketed dinner; additive). Earlier: `20261209000000_custom_menu_a_la_carte` (menu style, plus
menu price and expected orders on dishes; additive, existing menus stay per
guest). Earlier: migrations `20261125000000_custom_menus` (two new tables) and
`20261126000000_custom_menu_raw_items` (optional ingredient link on menu lines;
existing lines are unchanged). Both are additive. The
standard `npm start` runs `prisma migrate deploy` before serving.
