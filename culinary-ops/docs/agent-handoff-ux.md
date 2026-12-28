# Agent handoff: desktop UX and workflow fixes

**This is the active work list.** `ROADMAP.md` is inactive; don't take work from it unless Jeff asks.

Source: Jeff's improvement brief from a live inspection of the app (December 27, 2026). Every item in the brief is here under its original number. File references were checked against commit `8b206cf`. Batches 1 and 2 are merged. Batch 3 is in progress, one item at a time.

Finished items below describe the app as it was then. Where they mention the sidebar, read the top bar and section tabs.

How to read each item:
- **Cause** was confirmed by reading the code, unless marked *likely* or *seen live only*.
- **Corrected** means the code contradicts the brief. Follow this file, not the brief.
- **Done when** is the acceptance check.

---

## Ground rules

1. Paths are relative to `culinary-ops/`. Read `AGENTS.md` first: this Next.js version has breaking changes, and its docs are in `node_modules/next/dist/docs/`.
2. **Desktop only.** Don't spend time on phone layout, but don't break it: browser suites cover some phone views.
3. **Follow the new look on screen (approved December 28, 2026).** It replaces the plum sidebar, linen canvas and serif titles. One aubergine top bar, section tabs under it, white pages, Geist everywhere, Fraunces only in the wordmark, no all-caps labels, plain kitchen language. Colors and sizes are named once in `app/styles/tokens.css`; use the names, not hex. Red means over target or wrong, amber means incomplete; always say it in words too. **Printed packets keep the old paper look** (`app/styles/paper.css`): when you change a shared component, keep its print output the same with `print:` classes. See `docs/stylesheet-architecture.md`.
4. **Merging to `main` deploys to production.** Work on a branch, one pull request per batch. Never push to `main` or merge without Jeff's OK.
5. **This repository is public.** Keep sales figures, client or event names, invoice numbers and live record IDs out of code, tests, commits and pull requests. Use made-up fixtures.
6. **Don't change live data from code** without Jeff approving the exact list. Migrations must be additive; `npm start` runs `prisma migrate deploy`.
7. **Allergen checks are statements by a person.** `allergenReviewedAt` controls the "label not checked" warnings on recipe cards and client packets. Never set it from a guess, a default or a migration.
8. **Invoice reading stays in the browser.** No paid or outside extraction service (`docs/accounting-invoices.md`).
9. Before starting an item, confirm that its cause is still true.

### Checks

```bash
npm ci && npx tsc --noEmit && npm run lint && npm test && npm run build
```

Database and browser suites (starts a throwaway Postgres; needs Postgres binaries and Playwright, see `.github/workflows/ci.yml`):

```bash
PREP_BROWSER_SMOKE=1 BROWSER_CONTINUE=1 BROWSER_SUITES="morning-pulse venue-switcher url-state command-search" bash scripts/test-prep-postgres.sh
```

Run the full CI suite list before opening a pull request. Some suites depend on users and data created by earlier ones. Update a test when a label or flow changes on purpose; never skip or delete one to get a pass.

---

## Decisions

**Decided by Jeff (December 27, 2026):** Today always shows every venue. The venue picker must not filter it. This settles 0.3 as Option B in the brief.

**Decided by Jeff (December 28, 2026), for 1.4:** Burger and Fish Fry join the approved recipe categories, which now has 21.

**Still open, for 1.4:** what "gar" means. Cleanup gives it no suggestion, so someone should look at those recipes first. **Jeff approves the mapping before any live recipe changes.** The clear ones, which Cleanup suggests:

| Old | Into |
|---|---|
| Burgers | Burger |
| fish fry | Fish Fry |
| Entree | Entrée |
| Garnish / Finishing | Garnish |
| Marinade / Brine | Marinade/Brine |
| Salads | Salad |
| Sides | Side |
| Stocks | Stock/Broth |

---

## Order of work

| Batch | Items | Why |
|---|---|---|
| 1. Trust | 0.1, 0.2, 0.4, 0.3 | Today contradicts other screens |
| 2. Visual and accessibility | 2.4, 3.1, 3.2, 2.5, 2.3, 2.1, 2.2 | Mostly small and low risk; sets up the shared controls batch 3 uses |
| 3. Workflows | 1.6, 1.2, 1.1, 1.3, 1.4, 1.5 | Bigger changes; use a separate pull request for each |

---

## Batch 1: trust and logic

**Built December 27, 2026** and merged to main as pull request 40. What differs from the plan below:
- **0.1:** An event linked to an À la carte menu no longer asks for guests either. When an event and its linked plan fall on the same day, the event's row is the one shown.
- **0.2:** Found another cause: Today counted unchecked labels by ingredient name, so two ingredients with the same name counted once. Custom menus now check every dish for missing prices and labels, including dishes with no orders entered yet.
- **0.4:** The Invoices tab and hover menu show the red number too. The Ordering part of 3.2 is done.

The shared rules are in `lib/ingredients/ingredient-scope.ts` and `lib/dashboard/week-load.ts`. Use them for any new count.

### 0.1 Today is wrong about À la carte custom menus

**Problem.** Today says "guests not entered" for an À la carte menu that has expected orders on its dishes. The same confirmed menu is missing from "This week's event & banquet load".

**Cause**
- `lib/dashboard/work-list-data.ts:35` asks for a guest count whenever a line has no fixed total. It never reads the menu's `style` or `expectedOrders`.
- `lib/dashboard/morning-pulse-data.ts` loads banquets, events and festivals, but not custom menus.

**Do**
- [x] Add `style` and `items.expectedOrders` to the work-list query. Use `menuStyle` and the constants in `lib/menus/custom-menu.ts` instead of comparing raw strings.
- [x] `A_LA_CARTE`: never ask for guests. If no dish has expected orders, show "expected orders not entered" instead.
- [x] `PER_GUEST`: keep today's rule. `TICKETED`: require a guest count.
- [x] Add dated `CONFIRMED` custom menus to the weekly load. Show guests for Per guest and Ticketed; show total expected orders for À la carte, labelled "orders". Don't add orders to the guest total.
- [x] An Event can link to a Custom Menu or Banquet (`customMenuId`, `banquetId`). Show a linked pair once and count its guests once.

**Corrected.** "Next 72 hours" already includes custom menus. The brief's example was more than 72 hours away, so it was correctly absent. No change is needed there.

**Done when** unit tests in `lib/dashboard/work-list.test.ts` cover all three styles with and without orders, and `morning-pulse` shows a confirmed À la carte menu in the weekly load with no guest alert.

### 0.2 Counts disagree between screens

**Problem.** Missing-price counts differ between Today and Recipes. Unchecked-allergen counts differ between Today and the custom menu page. One line reads "1 prices at least 90 days old".

**Cause**
- **Missing prices use different scopes.** Today counts ingredients in recipes, custom menus or festival counts (`inUseIngredientWhere`, `lib/dashboard/morning-pulse.ts:9`). Recipes counts only those in recipes.
- **Recipes also counts names, not ingredients.** `RecipesTable.tsx` builds a `Set` of names, so two ingredients with the same name count once.
- **Allergens (likely).** Today skips raw ingredients added directly to a custom menu: `work-list-data.ts:42` keeps only lines with a `recipeId`. The custom menu page includes them.
- **Also found:** Cleanup's "Missing a price, unit or vendor" card says it is "the number on Today's integrity card", but it uses a wider scope (`ingredientUsageSelect` also counts purchases, old inventory and order guides). The two can differ.
- **Grammar:** `components/CostAudit.tsx:32`.

**Do**
- [x] Put the scopes in one shared module and use it on `/`, `/recipes`, `/cleanup` and `/custom-menus/[id]`. Count by ingredient ID.
- [x] Where scopes should differ, say so in the label: "in recipes", "on this menu", "on this week's dishes".
- [x] Include raw custom-menu ingredients in Today's price and allergen gaps.
- [x] Make Cleanup's integrity card match Today's, or correct its text.
- [x] Fix singular and plural for every count in `CostAudit.tsx`, not just the stale-price one.

**Done when** a test with one ingredient used only on a custom menu, and two ingredients with the same name, gives matching numbers wherever the label is the same.

### 0.4 The red number beside Ordering points to the wrong page

**Problem.** The red badge is the Cleanup backlog, but the link opens Invoices.

**Cause.** `Sidebar.tsx` puts `cleanupCount` on whichever group contains Cleanup (`hasCleanup`). `app/(app)/layout.tsx` loads only that count. The tabs in `components/SectionTabs.tsx` don't support badges.

**Do**
- [x] Load the number of invoices in `NEEDS_ATTENTION` in the layout, for managers and admins only. Staff can't open Invoices, so they get no red badge.
- [x] Show that number in red on Ordering. Hide it at zero.
- [x] Show the Cleanup count as a neutral badge on the Cleanup tab and in the sidebar's hover menu.
- [x] Update `MobileNav` as well; it receives the same prop.
- [x] Remove the "Separately, N ingredients… the number beside Ordering" note from `app/(app)/page.tsx:88`, along with its unused query.

**Tests to update:** `morning-pulse` (around line 65 it compares Today's note with the badge) and `url-state` (Ordering link name).

**Done when** the red number equals the invoices shown by the "needs attention" filter on the page it opens.

### 0.3 "Working at" contradicts "All venues"

**Decided:** Today stays on all venues. Fix the label, not the data.

**Cause.** "Working at" suggests the whole app follows the picker, but it only does two things:
- It chooses the venue shown on Schedule (week, print and cooks) and, unless one is picked on the page, on Monthly Tracker.
- It fills in the venue on new banquets, events and proposals, and on prep orders without a destination.

It doesn't filter Today or the banquet, event and proposal lists.

**Do**
- [x] In `components/VenueSwitcher.tsx`, change the visible label from "Working at" to "Default venue", and the accessible name to match.
- [x] Add a short tooltip: "Used for Schedule, Monthly Tracker and new records. Today shows every venue."
- [x] Keep "All venues" in Today's subtitle.
- [x] Show the venue name on Schedule and Monthly Tracker wherever it isn't already clear.
- [x] Don't add an "All venues" choice to the picker, and don't change `getActiveVenue`, the saved choice or the Today loaders.

**Tests to update:** `venue-switcher` finds the picker by "Working at venue". Keep its check that Today still says "All venues" after a venue is picked.

**Done when** the label describes what the picker does, and changing it leaves Today's contents the same.

---

## Batch 2: visual and accessibility

**Built December 28, 2026** and merged to main as pull request 41. What differs from the plan below:

- **Create drawer:** `components/Drawer.tsx` (`DrawerButton`, `Drawer`). Every page with a "+ New" toggle uses it, not only the five named: Banquets, Events, Festivals, Proposals, Home Meal Replacement, Ingredients and Vendors too. It is the browser's own modal dialog. Custom Menus and Home Meal Replacement no longer open the form by themselves when the list is empty.
- **Invoices:** the upload form closes on submit, and progress shows at the top of the page. An open invoice has "+ Add Invoices" beside its status.
- **`?new=1`** also opens the Custom Menus and Invoices forms, and is dropped when the drawer closes so a refresh doesn't reopen it.
- **Watchlist on Today:** per-guest and ticketed menus are judged on the guest or ticket price, because their dishes aren't sold one by one. Only complete costs can flag anything. The rule is in `lib/dashboard/custom-menu-watchlist.ts`.
- **Page width:** wide screens carry the class `page-wide`: invoice review, Schedule, Monthly Tracker and Ingredients. The Ingredients table still scrolls sideways at 1,440px, as it did before.
- **Smoking:** fields and buttons are the shared ones on a desktop. Phones and tablets keep 16px text and 44px buttons.
- **New browser suite:** `page-frame` checks left edges, widths, create drawers and who sees them.

### 2.4 The ⌘K backdrop covers only the top of the screen

**Cause.** The dialog in `components/CommandSearch.tsx` is `fixed inset-0`, but it renders inside the header, and the header's `backdrop-blur` makes `fixed` measure from the header instead of the window.

**Do**
- [x] Render the overlay with `createPortal` into `document.body`.
- [x] Put `ops-theme` on the portal's wrapper; some screen styles only apply inside it.
- [x] Keep it above the sidebar (`z-40`). Keep the focus trap, Escape, focus return and scroll lock.

**Done when** the whole window dims, sidebar included, and `command-search` passes.

### 3.1 Text contrast

**Cause.** Tokens in `app/styles/tokens.css:92`. Measured ratios (4.5 needed):

| Color | On cards | On canvas | On `stone` |
|---|---|---|---|
| `zinc-400` `#a3918f` | 2.93 | 2.63 | 2.41 |
| `zinc-500` `#7e6b6f` | 4.87 | 4.36 | 4.00 |
| Suggested `zinc-500` `#756266` | 5.56 | 4.98 | 4.57 |

**Do**
- [x] Change `--color-zinc-500` to `#756266`.
- [x] Move readable text from `text-zinc-400` to `text-zinc-500`, placeholders included (about 90 uses). Leave `zinc-400` for borders and decoration. Darkening `zinc-400` enough to pass would make the two shades nearly identical.
- [x] Check a printed recipe card and packet, since tokens are shared.

### 3.2 Names that don't match the visible text

- [x] **Ordering link** (`Sidebar.tsx`): name it "Ordering" and move the count explanation to `aria-describedby`. Do this with 0.4.
- [x] **Search button** (`CommandSearch.tsx`): use "Search or run an action…" as the name. Keep an `aria-label`, because the text is hidden on small screens.
- [x] **Invoice submit** (`InvoiceArchive.tsx`): remove `aria-label="Store invoice"` so the name is "Scan & review".

**Tests to update:** "Store invoice" is used in `accounting-invoices`, `local-invoices`, `invoice-workflow`, `invoice-quick-create` and `inbox-conversions`. The search button name is used in `url-state` and `morning-pulse`.

**Done when** Lighthouse desktop accessibility scores 100 on `/` and `/invoices`.

### 2.5 Small visual fixes

- [x] **Recipe title** (`components/RecipeWorkspace.tsx:129`): match `PageHeader`: `font-display text-[30px] font-semibold`.
- [x] **Recipe cost numbers** (`RecipeWorkspace.tsx:156-157`): one typeface, 2 decimals, full precision in a tooltip.
  - **Corrected:** don't fix this by adding `tabular-nums`. In this app that class also switches to the monospace font (`app/styles/utilities.css`), which is what caused the mismatch. Use the `.recipe-kpi-value` CSS, which sets aligned digits without changing the font.
  - For costs under $1, use `unitMoney` so a per-gram cost doesn't show as $0.00.
- [x] **Timing fields** (`app/(app)/recipes/[id]/page.tsx:263`): rename to "Labor (min)" and keep person-minutes in the hint. Align the three inputs by their tops: that field has a hint below its input, so `items-end` alone would misalign it.
- [x] **Ingredient row actions:** `recipe-workspace.css` fades them to 35% until hover. Remove the fade and separate Edit from Remove. **Also found:** Remove deletes the line immediately. Use `ConfirmSubmitButton` for ingredients and sub-recipes.
- [x] **Cost-share bar:** it is 3px with a tooltip already. Make it 4px, strengthen the contrast, and word the tooltip "N% of batch cost".
- [x] **Menu Rollouts** (`app/(app)/menus/page.tsx`): show packet links as chips named Launch Book, Costing, Order Guide, Allergens and Recipes. Add a short label to `PACKET_MODES`; its current labels are print titles. Don't show the venue name twice.
- [x] **Today rows:** add a `›` to each "Needs you now" row. They already have a hover background; make it easier to see.
- [x] **Today empty states:** tighten them. When the margin watchlist is empty, show over-target dishes from upcoming confirmed custom menus, using `buildCustomMenuPlan` rather than new math. Add quick actions: Upload invoice (managers), Paste a recipe, New custom menu.

### 2.3 One set of form controls

**Cause.** `components/ui.tsx` has `Button`, `Input`, `Select` and `Textarea`, but no date input. Smoking styles its own fields in `smoking.css`. Production uses raw inputs and buttons.

**Do**
- [x] Add `DateInput` to `ui.tsx`, built on the same field style and the browser's date picker.
- [x] Convert the screens in the brief first: `/production`, `/smoking` (including the misaligned "Clear filters") and `/invoices`. Then the other visible pages with `type="date"`.
- [x] Skip the hidden `/prep-orders` pages. Leave print layouts alone.
- [x] Keep field names, labels and form behavior the same.

### 2.1 One page width

**Cause.** `<main>` in `app/(app)/layout.tsx` allows 1,600px (`max-w-[100rem]`) and is centered. Smoking adds its own centered 1,200px column and 24px padding (`smoking.css`).

**Do**
- [x] Use one left-aligned width for tabs and content; start with `max-w-7xl`.
- [x] Let wide work screens opt out: invoice review, Schedule, Monthly Tracker, and any table that would start scrolling sideways at 1,440px.
- [x] Remove Smoking's own width, centering and outer padding.

**Done when** the title, tabs and content share a left edge on every sidebar page at 1,440px and 1,920px.

### 2.2 One "create" button per page

**Cause.** Index pages use `<details>` toggles or links. `PageHeader` already has an `action` slot at the top right.

**Do**
- [x] Put one primary button there: + New Recipe, + Start Smoker Run, + New Custom Menu, + Add Invoices, and the same for Menu Rollouts. Open the existing form in one shared drawer.
- [x] On Recipes, "Paste a recipe" becomes the secondary button.
- [x] Keep `/recipes?new=1` and the ⌘K "new recipe" action working. `CommandSearch.tsx` looks for the `#new-recipe` toggle, so change both together.
- [x] Style Production's "Preservation batches" and "Accounting closeout" links as secondary buttons.
- [x] Hide create buttons from people who can't create.

---

## Batch 3: workflows

### 1.6 Past events sit above upcoming ones

**Built December 28, 2026** and merged to main as pull request 42. Past menus list the most recent first. If the menu was moved to a new date or its status changed since the page loaded, Mark complete leaves it alone and the list refreshes. A completed menu drops out of Production planning for its date, as it did before; set its status back on the menu page to undo.

**Cause.** `app/(app)/custom-menus/page.tsx` sorts by date, oldest first, within each status.

**Do**
- [x] In Confirmed, list upcoming menus first (soonest at the top), then undated ones, then past ones.
- [x] On past ones, show "Past date" with a **Mark complete** button that sets the existing `COMPLETE` status. Managers only.
- [x] Use the Chicago calendar day (`lib/prep/prep-dates.ts`), so tonight's event isn't "past" during service.
- [x] Never change a status automatically.

### 1.2 Custom menu: autosave and course order

**Built December 28, 2026** and merged to main as pull request 43. What differs from the plan below:

- **Both dish forms save on leave:** the costing row and "Edit dish" share one queue per dish (`lib/workspace/row-saves.ts`). Only changed fields are sent, so two people editing different parts of a dish both keep their work.
- **Leaving the page:** a link, form or ⌘K waits for running saves, then goes. It asks only if something still isn't saved. Closing or reloading the tab always asks. The browser's Back button inside the app isn't covered.
- **Everyday course names** (Entrees, Desserts, Appetizers, Drinks and similar) keep the chef's wording and sort with that course. Without this, an existing menu could have printed Dessert before Entrees.
- **Existing menus change order** if their sections weren't already in course order. Custom names such as "Relish" now come last until they are moved.
- **Migration:** `20261228000000_custom_menu_section_order` adds one optional column.

**Cause**
- Each dish is its own form with a Save button (`DishCostingRow.tsx`).
- Sections appear in the order of their first dish (`buildCustomMenuPlan`, `lib/menus/custom-menu.ts:359`). `CUSTOM_MENU_SECTIONS` already lists the right course order but isn't used for sorting.

**Do**
- [x] Save a row when the chef leaves it. Show Saving, Saved or Retry with the existing `SaveStatus`, and remove the Save buttons.
- [x] Send one save at a time per row, in order. A slow reply must not overwrite newer typing. Keep typed values after an error. Don't save invalid or half-typed numbers.
- [x] Warn before leaving the page while a save is pending or failed.
- [x] Sort sections by `CUSTOM_MENU_SECTIONS`, with custom names after them. Treat "Main" as "Mains": the database default is "Main", which isn't in the list.
- [x] Add move up and move down for sections. This needs a new optional field for the saved order; empty means course order.
- [x] Apply the order inside `buildCustomMenuPlan`, so the screen, packet and proposal match.

**Done when** editing several dishes quickly, then reloading, keeps every value, and the printed packet has the same section order as the screen.

### 1.1 Recipe page: view first, edit on purpose

**Built December 28, 2026** and merged to `main` as pull request 44. What differs from the plan below:

- **Allergens are a full-width strip** under the header, in View and Edit. It carries the label warning, shelf life and hold days. The fourth summary card is now Yield, next to Menu Price.
- **Back button:** leaving Edit with the browser's Back button asks too, because `?edit=1` makes Back the natural way out. A half-added or half-edited ingredient row counts as unsaved.
- **Also open in Edit:** specials promoted to recipes, and recipe links on Cleanup, which is where recipes get fixed.
- **View splits "Migrated notes" from the steps,** the same way the printed card does. Edit still shows every line.
- **Yield quantity** accepts any decimal. The old field refused to save amounts such as 1.25.
- **Phones:** the header scrolls away in View; Edit hides the print links.

**Cause.** Managers always get the edit form. Staff already get a read-only version through `canEdit={false}` in `app/(app)/recipes/[id]/page.tsx`, so build on that.

**Do: view mode**
- [x] Open in View for everyone: formula, batch multiplier (0.5x, 1x, 2x, 4x), numbered steps, and an allergen strip at the top.
- [x] Add **Edit Recipe** for managers and admins, kept in the URL (`?edit=1`). Newly created and newly pasted recipes open in Edit.
- [x] Changing the multiplier must never change the saved recipe.
- [x] Leaving Edit with unsaved changes asks first.
- [x] In Edit, keep every tab's fields mounted. `updateRecipe` receives the whole form, so a missing field could be saved as blank.

**Do: saving and layout**
- [x] Disable Save Changes until something differs from the saved copy. An "Unsaved changes" message already exists, but it is triggered by clicks, not real differences. Compare form values, including method steps and allergens.
- [x] Say that ingredient rows save on their own, separately from Save Changes.
- [x] Put Menu Price, Yield Qty and Yield Unit together, and remove "Edit menu price in the summary above."
- [x] Move the "labels not checked" warning into the top allergen card and remove the lower Safety & Allergen card. Keep its shelf life and hold information in the top card or the HACCP tab.

**Tests to update:** `recipe-costing`, `ingredient-allergens`, `dietary-review`, `menu-rollout`, `recipe-dependencies` and `scripts/browser/recipe-workspace.mjs`. Check `recipe-import` and `workspace` too.

**Done when** opening a recipe shows no inputs except the batch multiplier, and the unchecked-label warning is visible without scrolling at 1,440 × 900.

### 1.3 Cleanup: work in bulk

**Built December 28, 2026** and merged to `main` as pull request 45. What differs from the plan below:

- **Suggestions read the name word by word** (`lib/cleanup/label-suggestions.ts`). A diet is suggested only when every word is a known plain product, so "Garlic salt", "Chili powder" and "Caesar salad kit" get nothing. An ingredient filed under the wrong category gets nothing either.
- **"Use suggestions" also works on the selected rows**, as well as one row at a time.
- **Mark checked lists each ingredient's current allergens and diet**, plus any suggestion nobody used. If a tag changed after the page loaded, nothing is marked and the list refreshes. **Label checked** on one row asks the same way.
- **Set diet** asks first only when it would replace a diet someone already set.
- **A diet picked on a row saves right away.** Allergens save with their own button, and only the boxes that changed.
- **Added a category filter**, so "all the produce" is one filter and one tick. Select all covers only the rows on screen.

**Cause.** `app/(app)/cleanup/page.tsx` has one form per row, and allergens can only be edited on the ingredient page.

**Do**
- [x] Add checkboxes and a sticky action bar: Set diet, and Mark checked.
- [x] Keep them separate: setting a diet must not mark a label as checked.
- [x] Mark checked asks first: "You've checked the labels for these N ingredients?" List the names. Apply only to selected rows, in one transaction, managers only.
- [x] Edit allergens on the row with the existing `AllergenPicker`. Keep scroll position and selection after saving.
- [x] Show suggestions as suggestions, marked "Suggested", and save nothing until the chef accepts.

**Corrected: narrow the suggestions.** The brief suggests spices → Vegan and dairy → Vegetarian + Milk. Those are not safe across a whole category:

| Suggest | Don't suggest |
|---|---|
| Vegan for plain raw produce and single spices | Anything for spice blends and rubs; they can contain wheat, soy, milk or mustard |
| Milk for dairy products | Milk for plant-based "milks" filed under dairy |
| Vegetarian for plain milk, cream and butter | A diet for cheese, yogurt or sour cream; some use animal rennet or gelatin |

Accepting a suggestion fills in the tag. It doesn't mark the label as checked.

**Done when** a test shows that suggestions and bulk diet changes leave `allergenReviewedAt` untouched.

### 1.4 Recipes list: categories, duplicates, speed

**Built December 28, 2026** and merged to `main` as pull request 46. What differs from the plan below:

- **Merges move one category at a time** (Cleanup → Recipes & names → Merge recipe categories). Each asks first and names its recipes. If the number of recipes changed after the page loaded, nothing moves. A manager can pick any approved category; there is no "accept all".
- **A merge leaves a note in each recipe's history,** but keeps the version and last-updated date, because nothing a cook follows changed. Printed cards stay current.
- **Suggestions cover spelling only** (`lib/recipes/recipe-categories.ts`): case, accents, plurals, spaces around "/", or one half of a paired name. A different word, such as "gar", gets no suggestion.
- **A recipe page left open during a merge** still saves its other changes and keeps the merged category.
- **Burger and Fish Fry joined the approved list,** as Jeff decided.
- **"Specials" isn't listed for merging.** The app files promoted specials there itself.
- **One table for every screen.** On a phone each row reflows into a card, instead of drawing a second list. 75 rows show at first, then **Show more**.
- **Menu and Food %** hide when no matching recipe has a menu price, counting matches not drawn yet.

*Jeff approves the category mapping before any live recipe changes.*

**Cause**
- `RecipesTable.tsx` makes a filter pill for every category in the data. The approved list (`RECIPE_CATEGORIES`, `lib/ingredients/categories.ts`) has 19, but the save action accepts any text.
- Every recipe is drawn twice: once in the desktop table and once in the hidden phone list.

**Do**
- [x] Replace the pills with a searchable category dropdown. Keep the `?category=` link working.
- [x] Add "Merge recipe categories" to Cleanup. Ingredient categories already have this (`moveIngredientCategory`); follow its pattern. Show how many recipes each merge would move, and ask first.
- [x] Propose a mapping for Jeff. Clear ones: Burgers/Burger, Entree → Entrée, Fish Fry/fish fry, Marinade / Brine → Marinade/Brine, Salads → Salad, Sides → Side, Stocks → Stock/Broth. Ask about unclear ones, such as "gar", and whether Burger and Fish Fry join the approved list.
- [x] Make the server accept only approved categories for new or changed values. A recipe with an old category must still save until it is merged.
- [x] When names repeat, show station, production code and last-updated date. **Corrected:** recipes have no venue field, so venue can't be shown. Station already appears when it is filled in.
- [x] Show 50 to 100 rows at a time and render only one layout. Search, filters and sorting must still cover every recipe.
- [x] Add `whitespace-nowrap` to Cost / yield unit.
- [x] Hide the Menu and Food % columns when no visible recipe has a menu price. **Corrected:** they show "—" because the recipe has no price, not because no menu is active.

### 1.5 Invoices: readable list and a real drop area

**Built December 28, 2026.** The list, drop area and supplier rule are merged as pull request 47. Reading details from the scan is its own change after it.

**Cause**
- The list leads with the filename. `InvoiceDocument` has vendor and invoice number, but **no date or total field**.
- Date and vendor are stored on purchase lines. Date and food total are also on the linked food expense. A vendor can be on the lines while the invoice says "Unassigned vendor".
- **Corrected:** drag and drop already works, for several files, on the whole upload form (`InvoiceArchive.tsx`). It just doesn't look like it.

**Do**
- [x] Show Vendor, Date, Invoice #, Total and Status as the main columns, with the filename underneath.
- [x] First fill them from saved lines and the food expense. This fixes most completed invoices without new reading or data changes.
- [x] The saved amounts cover food lines and may not equal the printed invoice total. Label the column "Food total" unless a real invoice total is added.
- [x] Then, as a separate change, read vendor, date, number and total in the existing in-browser reader. Show them as guesses to confirm, and store them in new optional fields.
- [x] Require a vendor before finishing an invoice. Enforce it on the server in both paths: `complete-review.ts` and `invoice-batch-data.ts`. Leave already completed invoices alone.
- [x] Build a dashed drop area with a highlighted state while dragging, click to browse, keyboard access and several files. Keep a real file input for tests and screen readers, plus the photo option and current limits (8 MB, 20 pages).

**Where this differs from the plan**
- **The scan's guesses are kept apart from confirmed values,** in their own fields. An unfinished invoice shows them marked "From the scan"; a finished one never does.
- **Only the date is filled in for you,** as it already was. Supplier, number and total wait for "Use these details", so nothing is approved from a guess by accident.
- **"Food total" stays, with a new "Invoice total" beside it,** because the two can differ.
- **Recording the invoice number turns on the existing duplicate check.** A second upload with the same supplier and number can't be confirmed as food spending twice.
- **Older uploads show guesses when opened,** not in the list. No existing invoice was changed.
- **Vendor search and the vendor filter** also find invoices whose vendor is only on their saved lines.
- **Finishing copies the vendor** from the saved lines onto the invoice. Only an invoice whose lines are all ignored needs one chosen.
- **Dropped files still start scanning right away,** as before, along with any files already chosen. Files picked by clicking wait for "Scan & review".

---

## When you finish a batch

1. Tick the boxes here and add the pull request number.
2. Report in plain language: what changed, what you tested, and what you didn't.
3. Include before and after screenshots at 1,440px, using test data only.
4. List anything Jeff needs to decide or check on the live site.
