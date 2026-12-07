# angryshallot roadmap

**This is the only roadmap.** All earlier roadmaps and plans were retired on 2026-11-28 (they remain in git history).
Built from three independent audits (Nov 27–28, 2026) and checked against `main` @ `2ae4ce0`.

How to use it:
- Work top to bottom. Each item has an ID, a status, the files to start from, and a "done when" check.
- Status: ⬜ not started · 🔧 in progress · ✅ done (add commit) · ⏸ waiting on a decision · ❌ dropped
- Anything marked **❓ Jeff** is a decision for the chef. Don't build past it without an answer.
- Before starting an item, re-check the claim against current code. The audits were read-only and some findings are source-only.
- Don't bulk merge, close or delete live data based on this document alone.

---

## Standing decisions (carry forward)

- **Personal use first.** The chef is the main user. A dedicated Cook view and team rollout were deferred on Nov 4, and confirmed again on Nov 28: **no phones for cooks yet**, so phone-only work (2.6, 2.7, 4.7, 4.10) waits.
- **Biggest weekly time sink is ordering: knowing what to order.** On-hand counts shipped on Nov 26 (`8b226ac`).
- **Paper is the line cook's interface.** Kitchen sheets print black and white; client documents print in color.
- **Local OCR only.** Paid AI extraction stays off.
- **Wheat always implies Gluten.** Gluten can be tagged on its own (barley, rye, malt, beer).
- **An ingredient is out of review** if it has never been reviewed or was last reviewed more than 6 months ago.
- **Never claim allergen-free or vegan without data.** Unknown prints "not recorded", never blank.
- **Home venue for the chef: The Station.**
- **No games in the app** (Jeff, 2026-11-29). Homestead and Trivia were removed; their tables and saves are kept.
- **Cleanup lives under Ordering, next to Ingredients** (Jeff, 2026-11-29). Ordering carries its count in the sidebar.
- **Today shows every venue** (Jeff, 2026-11-29); the Working-at picker scopes the other pages. **Past banquets and events fold away** into a closed "Past" section. **The banquet edit form keeps the essentials**; contact, sales manager, location and room are off the form, and saving keeps their stored values.
- **No commissary** (Jeff, 2026-11-29). Daily prep, Closeout and Prep reports are hidden from the sidebar, Today and ⌘K; their data, pages and printed QR links are kept. No new prep features (4.1, 4.2, 4.6 dropped).
- **Sub-recipes on station cards print in full with the parent dish** (Jeff, 2026-11-29, "I think we should still print it"; replaces the earlier commissary one-line rule). Confirm with Jeff when 5.6 is built.
- **Keep the brand.** Aubergine, porcelain, paprika, Fraunces / Inter / IBM Plex Mono, and the shallot divider as the house print accent.
- **The app is angryshallot, at angryshallot.com** (Jeff owns the domain, 2026-11-28). **Live on angryshallot.com since 2026-12-07** (D.1); `foxtownhq.thecatmeows.com` should keep forwarding for printed QR codes.
- **Foxtown's POS is Toast** (Jeff, 2026-12-07). Any POS sales import (Phase 6) targets Toast.

---

## Phase 1 — Safety rails (about 1 week, mostly invisible)

Goal: nobody can accidentally break production, lose data, or keep access they shouldn't have.

| ID | Status | Item | Start from | Done when |
|---|---|---|---|---|
| 1.1 | ✅ | **CI gate before deploy.** GitHub Action: `tsc`, lint, unit tests, Postgres integration tests, `next build`, and the browser suites that currently pass. Deploy only after it passes. | `.github/workflows/ci.yml`, `.do/app.yaml` (`deploy_on_push: true`) | Workflow added (2026-11-28): runs on every PR and push to `main`. Fixed the 3 known-broken browser tests plus `morning-pulse`, and four app bugs they exposed: invoice review crashed on a saved line whose id isn't a UUID; Monthly Tracker sales showed "$1.0K" vs "$1K" between server and browser; **invoice reading and PDF preview failed on older browsers** (switched to pdf.js's compatible build); Escape didn't close the sidebar's hover menu. Merged in cheffr3y/Dev#10. **Still open (Jeff, in GitHub settings):** turn on branch protection for `main` — require a pull request and the `checks` status check, 0 approvals. |
| 1.2 | ✅ | **Role checks read the database, not just the login token.** Every page, action and API now reads the user's current role, venue and existence from the database on each request. | `lib/auth/session.ts`, `lib/auth/current-user.ts`, `app/session-ended/route.ts` | Done 2026-11-28: browser suite `access-revocation` shows a demoted admin loses admin pages and manager APIs on the next click, and a deleted account is signed out cleanly (fails on the old code). The "account disabled" switch moves to 1.4. |
| 1.3 | ✅ | **Retire Inventory and Order Guides** (Jeff, 2026-11-28: the accounting team keeps inventory; menu-rollout order guides are separate and stay). Removed the hidden `/inventory` and `/order-guides` pages and their editing; the Festival order guide no longer shows a venue-inventory hint; old rows no longer count as "in use". Database tables and data are kept. | — | Done. Old rows still block deleting or merging the few ingredients that have them; clearing them is a later decision (3.6). |
| 1.4 | ✅ | **Confirm before delete.** Users: Deactivate / Reactivate instead of delete; delete asks first and explains when someone has recorded work (cheffr3y/Dev#12). Vendors, ingredients, prep orders, events, banquets, festivals and cooks now ask "are you sure?" before deleting; recipes and custom menus already did. Cooks already had Deactivate; their Delete warns it erases shift history. | `components/ConfirmSubmitButton.tsx` | Done 2026-11-28: browser suite `delete-confirmations` (Cancel keeps each record, OK deletes it; fails on the old pages) and `access-revocation`. |
| 1.5 | ✅ | **Date bugs.** Banquets, Events and Festivals now count as upcoming through their whole Chicago calendar day (before, they flipped to "Past" at 6 pm Central the evening before). Saved event dates always show as the saved calendar day, whatever the server's timezone; "printed on" dates use Central time. Festival venue labels no longer mention the retired inventory hint. | `lib/prep/prep-dates.ts` (`isUpcomingPlan`) | Done 2026-11-28: unit tests for the evening before, all day, after midnight and daylight-saving dates. |
| 1.6 | ✅ | **Quick-Create Ingredient is back in invoice review.** Unmatched lines (recognized or typed in with + Add Line) offer "+ New ingredient": name and cost unit, then **Create & match**. The ingredient is added under this supplier and matched to the line in place. The dead old review screen is deleted. | `components/InvoicePurchaseReview.tsx`, `lib/invoices/invoice-ocr-data.ts` | Done 2026-11-28: browser suite `invoice-quick-create` (recognized and typed-in lines; a dropped response retried creates exactly one ingredient). Supplier unlock and one-step Approve & Finish are still open (moved to 2.8). |
| 1.7 | ✅ | **Server headroom.** Jeff's DigitalOcean readings (2026-11-29): the live app already runs on 1 GB RAM / 1 shared vCPU ($12/mo), not the 512 MB `basic-xs` in `.do/app.yaml`, and memory peaks around 50–55% over the last week. Decision: no upgrade. Follow-up: set `instance_size_slug` in `.do/app.yaml` to the live plan's exact slug (waiting on Jeff to read it from Settings → App Spec), so re-creating the app from the spec can't shrink it. Revisit if Runtime Logs show out-of-memory / exit code 137. | `.do/app.yaml` | Done (no upgrade needed); spec slug follow-up pending. |
| 1.8 | ✅ | **Repair stale browser suites** (done 2026-11-29). Rewritten for the invoice grid: `inbox-conversions`, `local-invoices` (now photo + two-page scanned-PDF OCR, two-tab draft conflict, lost save, proxy-origin checks). Updated to current screens: `price-trends`, `menu-rollout`, `print-controller`, `style-cascade`, `to-go`. `accounting-invoices` now makes its own fictional scan and photo. Suites that edited shared fixtures (`workspace`, `recipe-dependencies`) now clean up, which fixed the `event-planning` interference. `venue-directory` no longer hangs on GitHub (10 s). Found and fixed on the way: the invoice grid could show a bogus "vs last price" after an ingredient's cost unit changed. **Stays manual:** `smoking`, which needs the chef's private thermometer screenshot (never committed). | `scripts/browser/cases/*.mjs`, `.github/workflows/ci.yml` | Done: 31 browser suites pass in CI (29 in the main harness, plus to-go and venue-directory). |

**Phase gate:** CI is green, there are no one-click deletes, and the role-revocation test passes.

---

## Phase 2 — Quick wins you'll see (1–2 weeks)

| ID | Status | Item | Start from | Done when |
|---|---|---|---|---|
| 2.1 | ✅ | **Venue switcher.** A "Working at" picker in the top bar (desktop and phone) saves your venue; Today, Schedule, Banquets, Events, Monthly Tracker and prep orders follow it, and it persists across pages and reloads. | `components/VenueSwitcher.tsx`, `lib/venues/venue-actions.ts` | Done 2026-11-28: browser suite `venue-switcher` (switch, follow, persist, phone header fits). Still open: an "All venues" view for admins, and saying on company-wide pages that they ignore the venue. |
| 2.2 | ✅ | **Old closeouts off Today.** Today's closeout card shows only this week's open days (today + 6 before); older open days sit in a collapsed **Needs reconciling** list with a count and start date. Nothing is closed automatically. | `lib/dashboard/morning-pulse.ts` (`splitCloseoutQueue`), `app/(app)/page.tsx` | Done 2026-11-28 (unit-tested). |
| 2.3 | ✅ | **Remove duplicate tabs.** Events/Banquets/Festivals lose the second tab row (`EventsTabs`, which also left out Custom Menus); Daily Prep loses its second bar, and **Closeout** becomes its own Kitchen tab (admins). Dead `PrepOrdersTabs.tsx` deleted. | `lib/navigation/nav.ts` | Done 2026-11-28. |
| 2.4 | ✅ | **Empty looks different from zero.** Unentered guest counts read "guests not entered" (banquet cards and page, Today's event load, which also counts plans without guests); the margin card says "No active menu for this venue" instead of a green 0; Festival revenue and food cost read "Not forecast yet" until a menu mix exists. | `lib/banquets/guest-count.ts` | Done 2026-11-28. Closeout and other empty states: revisit with 4.9 (Today as a work list). |
| 2.5 | ✅ | **Quieter ingredient and recipe rows.** The repeated "Price trend needs 2 comparable approved purchases" line is gone from table rows (still explained on the ingredient page). List-row unit costs use 2 decimals from $1, 3 under $1, 5 only for tiny per-gram costs; menu prices 2. "Review duplicates (0)" no longer shows when there are none. | `lib/recipes/costing.ts` (`unitMoney`), `components/PriceTrend.tsx` | Done 2026-11-28. Detail pages and prints keep full precision. |
| 2.6 | ⬜ | **Inputs and buttons that work on phones.** Use 16px input text so iOS doesn't zoom in, 44px buttons on touch screens, and let wide tables scroll sideways. | `components/ui.tsx` (`fieldBase`, `Button`) | No iOS zoom on any form. No page scrolls sideways at 390px. |
| 2.7 | ⬜ | **Recipe filters on phone.** Currently the first result sits about 1,670px down. Show search, station and one Filters button above the results. | recipes catalog page | The first recipe is visible without scrolling at 390px. |
| 2.8 | ✅ | **Small fixes from the audits.** Smoking no longer asks for a "correction reason" on a brand-new reading (2026-11-28). Done 2026-11-29: the supplier picked at upload can be changed until a line is approved (approved lines then fix it; checked on the server too); "Run local invoice OCR" rebuilds the grid in place instead of reloading the page. Re-checked: Approve + Finish are already one step when every line is reviewed ("Approve All" completes the invoice, since Nov 4); "Finish invoice review" only appears when lines were changed elsewhere, e.g. Monthly Tracker. | `components/InvoicePurchaseReview.tsx`, `lib/invoices/invoice-ocr-data.ts` | Database and browser tested (invoice-workflow). |

**Phase gate:** the chef can do Today → invoice (with a new ingredient) → recipe → closeout → count with no dead ends.

---

## Phase 3 — Trust the numbers (3–6 weeks)

Goal: the same recipe, ingredient and event tell the same story on every screen.

| ID | Status | Item | Start from | Done when |
|---|---|---|---|---|
| 3.1 | ✅ | **One cost-completeness rule.** `buildCostStatus` (lib/recipes/costing.ts) decides complete vs. estimate everywhere: valid yield, at least one line, every ingredient priced with a real quantity and a convertible unit, every sub-recipe present, convertible, acyclic and complete. **Done:** Recipes list ("Incomplete: …" instead of $0.00 or a green badge; no food-cost % on estimates), recipe quick-view, Menus list and detail (same validated-dish average, "4 of 6 dishes validated"), Today's margin card, Banquets and Events ("Estimate · N dishes incomplete"), and Custom Menus ("8 of 12 dishes fully costed"; no food-cost % until all are complete). **Printed packets (2026-11-29):** recipe card with costing ("Batch cost estimate", no food-cost % until fully costed), Menu launch book (Estimate per dish, no margin/FC % on estimates, "N of M dishes validated", par-weighted FC % only when every priced dish is complete), Custom Menu packet (matches its screen), and Festival packet (Estimate per item; headline cost/profit marked estimate and net margin held back while any item is unlinked or incomplete). The Festival proposal and accounting screens still show un-flagged totals; that belongs with 4.8. | `lib/recipes/costing.ts` | Unit-tested (each blocker). Cheese Curds (no ingredients) now reads Incomplete in the list and quick-view; Annex Small Plates list and detail use the same average. |
| 3.2 | ⏸ | **One rounding rule for pull lists.** Not reproduced (2026-11-28): Events and Banquets use the same planner and the same number formatter, with no rounding in between; the audit's 4 lb vs 1.45 lb most likely came from different quantities on its sample data. ❓ Jeff: if you see two printouts disagree for the same food, send both and this gets fixed against the real case. | `lib/banquets/banquet.ts`, `lib/purchasing/shopping.ts` | — |
| 3.3 | ✅ | **Allergen review status on recipes and packets.** Recipe cards (screen and print, including banquet/custom-menu/prep packet cards) now add "N ingredient labels not checked, M overdue for review — verify before serving" under the allergen profile, counting the whole sub-recipe tree; the recipe page's Safety summary says the same. Frozen historical snapshots without review dates show nothing (unknown, not unchecked). D6 done 2026-11-29: the Custom Menu client menu prints "Vegan" / "Vegetarian" only when the tags prove it (untagged dishes print no diet mark), the allergen grid gains a Diet column ("Not recorded" when unknown), and a "Before you print" box (screen only) lists unchecked allergen labels and dishes with no diet record. | `lib/recipes/label-review.ts`, `components/RecipeDossier.tsx` | Unit-tested (tree walk, de-duplication, snapshot dates). |
| 3.4 | ✅ | **"Needs attention" counts say what they count.** Today's integrity card reads "N ingredients missing a price, unit or vendor" (drills to that exact list) and adds "Separately, N ingredients used in recipes need a label check or a price — the number on the Cleanup badge" (links to Cleanup). The badge's hover/screen-reader label says the same. | `app/(app)/page.tsx`, `components/Sidebar.tsx`, `lib/cleanup/cleanup-badge.ts` | Done 2026-11-28: `morning-pulse` asserts Today's note equals the badge. |
| 3.5 | ✅ | **Price "verified" vs. "changed".** An approved purchase that becomes an ingredient's price source now refreshes its price date to that invoice's date even when the price is unchanged; an older invoice never moves it back, a future-dated one is capped at today. The change history stays in invoice price changes. | `lib/invoices/invoice-cascade.ts` | Done 2026-11-28: integration test `price-verification` (same price, older invoice, later change). |
| 3.6 | ✅ | **Old Inventory / Order Guide rows.** Jeff, 2026-11-29: export, then clear. Admins get an "Old Inventory and Order Guide records" card at the bottom of Cleanup: **1. Download CSV**, then **2. Clear** (unlocks after the download, asks to confirm, and refuses if the rows changed since the page loaded). Festival and menu-rollout order guides are other tables and are not touched. | `lib/cleanup/retired-records.ts`, `app/(app)/cleanup/` | Done in code; Jeff presses the two buttons on the live site. Database and browser tested. |
| 3.7 | ✅ | **Count every ingredient reference.** Usage counts, the Unused filter, delete and merge now include Custom Menu raw lines and Purchase Count lines (one shared list, `ingredientUsageSelect`); purchase-count history can no longer be erased by deleting its ingredient. Custom-menu raw ingredients count as "in use" on Today. The ingredient page lists its custom menus and purchase counts. | `lib/ingredients/ingredient-replacement.ts` | Done 2026-11-28: integration test `ingredient-references`. |
| 3.8 | ✅ | **Server-side search.** The app shell no longer loads every recipe and ingredient on every page; ⌘K asks `/api/search` as you type (every word must match) and also lists the pages you can open. | `app/api/search/route.ts`, `components/CommandSearch.tsx` | Done 2026-11-28: browser suite `command-search`. Invoices, vendors and events in search can come later. |
| 3.9 | ✅ | **Basic speed work.** Production planning loads printed prep packets in one query; 10 lookup indexes; the shell no longer loads the catalog (3.8); recipe pages build each row's edit form only when opened — an 80-line recipe page went from 1,009 KB to 626 KB in the test data. Measured, not done: the audit's "catalog multiplied per row" was mostly not real (React already de-duplicates it; sharing it via context saved ~2%); the remaining whole-app refreshes follow price/ingredient edits that genuinely change many pages, and are cheap now the shell is light. | `components/RecipeIngredientEditor.tsx`, `lib/production/production-planning-data.ts` | Done 2026-11-28. |
| 3.10 | ✅ | **One Cleanup page.** `/cleanup` now also holds the "missing a price, unit or vendor" list (Today's number), the full duplicate comparison with vendor/codes/cost and Keep → merge links, the compare-any-two picker, and Unused ingredients. `/items/cleanup` forwards to the right section; staff can read Cleanup but get no merge tools. | `app/(app)/cleanup/page.tsx` | Done 2026-11-28. Bulk "Label checked" and inline price edits: later. |
| 3.11 | ⬜ | **Data fixes found while printing.** Two pepper items, Spices vs Spices & Seasonings, Water filed under Frozen, Ketchup and canola needing a density, the `eac` unit, steps missing their first letter (Brisket 6–7, Pork 6/11/13, Maitake 3), Coleslaw and Field Greens with no method, storage notes stored as steps, and the "Mustard Powder[…]" name. Run `scripts/report-gluten-tags.ts`. | Cleanup page; edit the records | All are fixed in the live data by the chef or with the chef's OK. |

**Phase gate:** every cost, count and allergen summary shows its value, scope, completeness and date.

---

## Domain move — angryshallot.com (live 2026-12-07)

Jeff, 2026-11-28: fix the app up first, then move it to its own domain. Jeff, 2026-12-07: angryshallot.com is live.

| ID | Status | Item | Start from | Done when |
|---|---|---|---|---|
| D.0 | ❌ | **Check printed QR codes.** The repo's deploy file sets `APP_BASE_URL=https://angryshallot.com`, which isn't hosted yet. If the live app uses it, QR codes printed since ~Nov 25 point nowhere. Scan one recent packet; if it fails, set `APP_BASE_URL` in DigitalOcean to the current address until the move. | `.do/app.yaml`, `components/ProductionJobQr.tsx` | A freshly printed QR code opens the right page on a phone. Now that the domain is live, new codes point at angryshallot.com; what remains is the old-address check in D.2. |
| D.1 | ✅ | **Move the app to angryshallot.com.** Add the domain in DigitalOcean (Settings → Domains) and the DNS records at the registrar; set `AUTH_URL` and `APP_BASE_URL` to `https://angryshallot.com`; keep `foxtownhq.thecatmeows.com` forwarding to the new address for months, because already-printed QR codes use it. Everyone signs in once more after the switch. | `.do/app.yaml`, DigitalOcean dashboard, domain registrar | Both addresses open the app; old QR codes still work; login works on the new address. **Live 2026-12-07** (Jeff): `angryshallot.com` and `www.angryshallot.com` both answer with the login page. QR follow-ups dropped (Jeff, 2026-12-07). |
| D.2 | ❌ | **Old address still forwards.** On 2026-12-07 `foxtownhq.thecatmeows.com` gave no response from a Claude cloud session (that network is restricted, so this may be a false alarm). | DigitalOcean → Domains, registrar DNS | Scanning a QR code printed before the move opens the right page on a phone. |
| D.3 | ⬜ | **Signing in returns you to the page you asked for.** On 2026-12-07 the login redirect carried `callbackUrl=https://localhost:8080/`. Code check: the login page ignores `callbackUrl` (it reads `returnTo`, default `/`), so sign-in still lands on Today, not localhost. The real gap: for most pages the signed-out redirect sets no `returnTo`, so a deep link (a recipe, a banquet) lands on Today after sign-in. Only a few routes (smoking, closeout scan, preservation) set it. | DigitalOcean env vars, `lib/auth/`, `middleware` / `proxy` | Opening a recipe link while signed out, then signing in, lands on that recipe. |

## Phase 4 — Connect the planning modules (next release, 1–3 months)

Goal: plan once, prep once, buy once.

| ID | Status | Item | Done when |
|---|---|---|---|
| 4.1 | ❌ | **Demand ledger and Production board.** Dropped 2026-11-29: no commissary, so plans no longer feed a Daily Prep that needs de-duplicating. | — |
| 4.2 | ❌ | **"Send to prep" from a plan.** Dropped 2026-11-29: no commissary. | — |
| 4.3 | ✅ | **Custom Menus feed Production** (2026-11-29). Dated Draft/Confirmed custom menus are Production sources: per-guest or fixed amounts, purchased items (buns) in their own unit, and a line with no amount is reported, never counted as zero. Events feed Production through the Banquet or Custom Menu they link to. | Both show up in the planner. Unit and browser tested. |
| 4.4 | ✅ | **Events become calendar entries** (Jeff, 2026-11-29; done the same day). An Event holds date, headcount, location and notes and links to one Banquet or Custom Menu (or starts a Custom Menu from the event). The migration moved every event menu to a linked Custom Menu with the same dishes and amounts (planned servings → fixed total in the recipe's yield unit); old event-menu rows are kept. The event page flags a headcount that disagrees with its linked plan. | Events show no menu of their own; old event menus open from their event; dishes, amounts and costs match (database-tested). |
| 4.5 | ✅ | **Specials can become recipes** (2026-11-29). A saved special shows a "Promote to recipe" review: the exact new recipes it will create (the special and each temporary sub-recipe it uses, under Specials), then creates them in one step after a confirm. Catalog recipes it uses are linked, never copied or changed; a name already in the catalog, repeated lines in different units, or a missing ingredient stops it with a plain message. Only the owner's saved version is promoted, once; the special then links to its recipe. | A special that sells doesn't have to be rebuilt by hand. Unit, database and browser tested. |
| 4.6 | ❌ | **"Start from…" for daily prep.** Dropped 2026-11-29: no commissary. | — |
| 4.7 | ⬜ | **Plan pages: autosave and phone layout.** Remove the per-row ✓ buttons, and make Banquet, Event and Festival detail pages fit at 390px. | Counts can be edited from a phone. |
| 4.8 | ✅ | **Festivals: 9 tabs down to 4** (2026-11-29): Overview, Menu & forecast (with Builds), Accounting & proposal, Print (packet, prep sheet, order guide, recipe guide); the open tab's pages show as small links underneath. Overview now leads with "Still to fill in": attendance, capture rate, tents, items and prices, menu mix, unlinked recipes, incomplete costs, labor and expenses, each linking to where it's fixed; food cost reads "estimate" until everything is in. | Fewer tabs, and missing inputs are obvious. Unit and browser tested. |
| 4.9 | ✅ | **Today as a work list** (2026-11-29). A "Needs you now" card at the top of Today ranks: **Now**: in the next 72 hours, a BEO changed after it was locked (fields, pax change, reprint link), an event with no menu linked, missing guest counts, a plan with no dishes, and invoices needing attention; **This week**: the same plan problems later in the week and ingredients with no price on this week's dishes; **Review**: invoices to review, stale prices and unchecked allergen labels on this week's dishes. Beside it, the next 72 hours. Staff see no invoice items. | The chef can name the next urgent task within 10 seconds. Unit and browser tested. |
| 4.10 | ⏸ | **Recipe Cook view.** Read-only, large quantities, scale to a target yield ("make 18 lb"), allergens and critical control points up top. ❓ Jeff: deferred since Nov 4. Revive it? | — |
| 4.11 | ✅ | **Weekly combined prep for banquets** (2026-11-30). This week's prints gain a combined prep sheet: each menu item and every level of sub-recipe totalled once across the week's active events, with each event's share listed under the total; **Combined prep** prints each dish once at its week total (first-level sub-recipes under the dish, deeper builds combined at the back). Event cook packets stay separate. | One sheet answers "how much of each thing this week". Browser tested (production-jobs). |
| 4.12 | ✅ | **Event proposals: the leadership decision pack** (2026-11-30). Events → Proposals, modelled on Foxtown's 12-section event template: narrative, run of show, pre-sold vs day-of revenue, costs, staffing (RACI), presale checkpoints, risks, two approval gates with sign-offs, post-event reconciliation. Totals are calculated, never stored (food cost per guest from a linked Custom Menu, loaded labor, break-even guests, downside/target/upside capped at capacity); "Still to fill in" lists what blocks the gate review. Prints a Letter pack; an approved proposal can go on the calendar as an Event. | Unit tests for the math; browser suite `event-proposals` in CI. |

---

## Phase 5 — Design system and print (runs alongside phases 3–4)

| ID | Status | Item |
|---|---|---|
| 5.1 | ✅ | Role-based colors (2026-11-29): `action` (links, mauve), `watch` (warnings/estimates, ochre), `safety` (errors/allergens, brick) and `good` (complete, olive), each with a full shade scale. Every page and component moved over in one mechanical pass; the remapped Tailwind palettes (`blue` that rendered mauve, partial `amber`/`red`/`emerald`) are gone, so unmapped shades no longer fall back to stock Tailwind colors. Paper previews keep their print-safe values under the new names. |
| 5.2 | ✅ | Fonts (Jeff approved, 2026-11-29). Printed recipe cards and packets now use the house faces, Fraunces and IBM Plex Mono; Cormorant Garamond and JetBrains Mono are removed from the app. |
| 5.3 | ✅ | One page header (2026-11-29): `PageHeader` takes a title, a context line (venue · date · status), one primary action and a "More" menu; older pages keep their subtitle. Smoking (list and run, no more nested `<main>`), Specials and the Event page are on it. |
| 5.4 | ✅ | Type floor (2026-11-29). Screens: no text under 12px (29 files raised to `text-xs`); uppercase section labels use the sans face, so monospace is left to numbers and codes; emoji replaced by words ("Phone:", "Email:", "Notes:", "Weather:") or dropped where the line is already a colored warning (plain ✓ / ✕ marks stay). Printed documents (recipe cards, packets, prep sheets, schedule print) keep their sizes and mono labels, since they are laid out to fit a page. |
| 5.5 | 🔧 | Loading states. Shared `SaveStatus` (Saving… / Saved / error with Retry) is in and drives the invoice draft line; `EmptyState` already existed; a `PageLoading` placeholder component exists. **Per-section loading screens were tried twice and backed out.** App-wide (2026-11-28): pages streamed before access checks, so "not allowed" redirects happened late in the browser. Per-section on open-to-all sections (2026-11-29): after a save, the page kept showing the old values (dietary-review, menu-rollout, event-planning and event-calendar all failed; all passed with the loading files removed). Next try: show progress inside the forms that save (pending buttons, `SaveStatus`) rather than route-level loading screens. |
| 5.6 | ✅ | **Print redesign.** Sub-recipes print in full with the parent dish (Jeff, 2026-11-29; replaces the earlier one-line commissary rule). **Done (2026-11-29):** station cards finished in the v3.1 look on every packet (shared card): shallot in the top band, paprika period ending the title and section names, the shallot divider under the header, a "fin" end mark after the last step, wordmark and code in the footer. Custom Menu packet (the reference packet): client menu branded (shallot divider between courses, wordmark); new **Make-ahead list** (every recipe and sub-recipe, longest first, recipes with no time flagged at the bottom), **Station index**, and **Order list by vendor** (full packet only; rounded up to whole cases or packs, "No vendor set" grouped, nothing on hand taken off); station cards print grouped by station. **Rolled out (2026-11-30)** as one shared piece (`components/ChefCopy.tsx`): Banquet cook packet gets all three (order list from the same planner as the prep sheet); Festival packet gets the make-ahead list and station index, with a link to its existing order guide (which already takes off on-hand counts); Menu launch book and To-go packet get the make-ahead list and station index at one standard batch, next to their existing vendor order guides. Prep order packet left as is: Daily prep is hidden since the commissary stopped (Jeff, 2026-11-29). Unverified: how many ingredients have a vendor and pack size filled in; rows without one print "No pack size set" and round to whole units. |
| 5.7 | ✅ | One set of print controls (2026-11-29). The Custom Menu packet, all six Festival printouts, the prep shopping list and the Production purchase count moved onto `PrintController` (density, print button, `?print=1`); every printout now uses it. The banquet packet and Menu launch book no longer print a second title block: the packet header carries the printed time and the page rules stay. |

---

## Phase 6 — Later (only after the core is connected)

- Yield library: suggest recipe yields from actual smoking, preservation and prep runs.
- Price-change digest on Today: "Butter +12% moved 6 dishes; 2 are now over target."
- Guest dietary counts on plans, checked against each dish's allergens.
- Link Cook ↔ User and add a wage band, so scheduled labor can appear in Monthly Tracker.
- Show banquet and festival load in the Schedule header.
- POS sales import from **Toast** (Jeff, 2026-12-07). Check what Toast offers for exports or API access before planning; don't assume an API is available to us.
- Move invoice and smoking files out of the database into object storage.
- Store money as integer cents in new columns. Migrate old columns only with reconciliation tests.

**Not planned:** chat assistant, auto-ordering to vendors, recipe marketplace, multi-tenant SaaS.

---

## Open decisions for Jeff

1. ~~Is the Cook view and team rollout still deferred?~~ Yes — no phones yet (Nov 28).
2. ~~Inventory and Order Guides: retire or revive?~~ Retired (1.3). Remaining: keep or clear their old rows (3.6).
3. ~~Events: merge into Custom Menus, or keep as a light type?~~ Calendar entries linked to a Banquet or Custom Menu (4.4, built Nov 29).
4. ~~Do the Break Room games stay in this app?~~ Removed (Nov 29).
5. ~~Does Cleanup stay in the top-level sidebar?~~ Moved under Ordering, next to Ingredients (Nov 29).
6. ~~Upgrade the server size? (1.7)~~ No: the live app already has 1 GB and peaks ~55% (Nov 29).
7. ~~Which POS system, if any?~~ Toast (Dec 7).
8. ~~When to move to angryshallot.com (D.1)?~~ Live Dec 7; D.2 and D.3 checks open.
9. Phase 3 is not fully closed (3.11 data fixes, 3.2 waiting on a real case). Next after the domain checks: 3.11 together, or something from Phase 6?

## Change log

- **2026-12-07** — QR follow-ups dropped (D.0, D.2; Jeff). D.3 re-scoped after a code check: the localhost callback is ignored; the gap is deep links losing their page.
- **2026-12-07** — angryshallot.com live (D.1). Added D.2 (old address forwarding) and D.3 (sign-in redirect showed localhost). POS is Toast. Logged Nov 30 work as 4.11 (weekly combined prep) and 4.12 (Event proposals).
- **2026-11-29** — 5.7 every printout on the shared print controls; no doubled packet headers.
- **2026-11-29** — 5.4 12px text floor on screens, mono for numbers only, no emoji; 5.5 shared SaveStatus in (per-section loading screens backed out: pages showed stale values after a save).
- **2026-11-29** — 5.1 role-based colors (action / watch / safety / good); 5.3 one page header with context line and More menu.
- **2026-11-29** — 1.7 closed from Jeff's DigitalOcean readings: live app has 1 GB, peaks ~55%; no upgrade.
- **2026-11-29** — Screen fixes (Jeff): Today shows all venues; past banquets/events fold away; banquet edit form trimmed to essentials.
- **2026-11-29** — 4.8 Festivals: four tabs; Overview leads with what is still missing.
- **2026-11-29** — 5.2 printed cards use Fraunces + IBM Plex Mono; old print fonts removed.
- **2026-11-29** — 4.9 Today has a ranked "Needs you now" list and the next 72 hours.
- **2026-11-29** — 4.5 Specials can be promoted to recipes (reviewed, never overwrites).
- **2026-11-29** — 4.4 Events are calendar entries linked to a Banquet or Custom Menu (event menus moved); 4.3 Custom Menus feed Production.
- **2026-11-29** — No commissary (Jeff): Daily prep, Closeout and Prep reports hidden (data kept); 4.1, 4.2, 4.6 dropped; sub-recipes print in full with the dish.
- **2026-11-29** — 1.8 done: every browser suite but smoking repaired and running in CI; invoice grid "vs last price" unit fix.
- **2026-11-29** — 2.8 invoice supplier correction and in-place OCR refresh; 3.1 printed packets follow the cost rule; 3.3 vegan/vegetarian marks and before-print warning on the client menu.
- **2026-11-29** — Jeff's decisions: 3.6 export-then-clear built; games removed; Cleanup moved under Ordering; 4.4 Events become calendar entries; 5.6 commissary rule for sub-recipes; 1.7 waits on DigitalOcean readings.
- **2026-11-28** — 3.9 done (recipe page ~38% smaller); 5.2 print fonts lazy-loaded; 5.5 loading skeleton tried and backed out (it delayed access redirects).
- **2026-11-28** — 3.10 one Cleanup page; 3.9 batched packet loading and lookup indexes.
- **2026-11-28** — 3.4 self-describing counts, 3.5 verified price dates, 3.8 server-side search.
- **2026-11-28** — 3.1 extended to Custom Menus; 3.3 label-review status on recipe cards and packets; 3.7 every ingredient reference counted.
- **2026-11-28** — Phase 3 started: 3.1 shared cost-completeness rule on recipes, menus, Today, banquets and events; 3.2 not reproduced. Phone work stays deferred (Jeff).
- **2026-11-28** — 2.2, 2.4 and 2.5 done together.
- **2026-11-28** — 2.1 venue switcher, 2.3 duplicate tabs, and the Smoking part of 2.8 done together.
- **2026-11-28** — 1.5 (dates) and 1.6 (Quick-Create Ingredient) done together, at Jeff's suggestion to batch items.
- **2026-11-28** — 1.4 done: deactivate users (#12) and confirmations on all record deletes.
- **2026-11-28** — Added the domain move to angryshallot.com (D.0 QR check now, D.1 after Phases 1–3).
- **2026-11-28** — 1.2 done (database-checked roles). 1.3 done: Inventory and Order Guide pages retired at Jeff's request; README's separate roadmap list removed.
- **2026-11-28** — CI found two more app bugs (older-browser invoice reading, sidebar Escape); both fixed.
- **2026-11-28** — 1.1 started: CI workflow, 4 browser tests repaired, 2 app bugs fixed; 1.8 added for the remaining stale suites.
- **2026-11-28** — Created from three audits. Retired: old `ROADMAP.md`, `docs/agent-execution-roadmap.md`, `docs/agent-execution-progress.md`, `docs/soigne-roadmap.md`, `docs/app-improvements-roadmap.md`, `docs/enterprise-experience-review.md`, `docs/print-redesign-plan.md`.
