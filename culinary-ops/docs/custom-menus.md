# Custom Menus

**Custom Menus** (Culinary & Events → Custom Menus, `/custom-menus`) hold one-off
menus built for a single occasion: an internal BBQ, a pop-up, a tasting. Each
menu lives on its own page and prints one packet to send.

## Two ways to cost a menu

Pick one when you create the menu; switch any time with the **À la carte /
Per guest** toggle at the top of the menu page. Switching keeps every amount
and price as entered.

- **À la carte** (new menus start here): a limited or pop-up menu where each
  dish has its own price. Every dish shows its **plate cost** (one portion) as
  soon as it is added; no guest count needed. Type a **menu price** in the row
  and food cost %, margin and the **price at target** (plate cost ÷ target food
  cost) update as you type; **Save** stores the row. A dish with no price of its
  own uses the recipe's saved menu price when the portion converts to the
  recipe's yield unit. **Expected orders** are optional: they set the scaled
  recipes, pull list, Production purchasing and the forecast food cost and
  sales. A dish without them is costed per plate but left out of prep.
- **Per guest** (banquet or prix fixe): the original model below. Each dish is
  guests × portion, or a fixed total; the menu has one price per guest. Dishes
  also show their plate cost.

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

Apply migration `20261209000000_custom_menu_a_la_carte` (menu style, plus
menu price and expected orders on dishes; additive, existing menus stay per
guest). Earlier: migrations `20261125000000_custom_menus` (two new tables) and
`20261126000000_custom_menu_raw_items` (optional ingredient link on menu lines;
existing lines are unchanged). Both are additive. The
standard `npm start` runs `prisma migrate deploy` before serving.
