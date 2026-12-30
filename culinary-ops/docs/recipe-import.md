# Pasting recipes

Recipes → **Paste a recipe** (`/recipes/import`, managers and admins; also in ⌘K). Paste a recipe copied from ChatGPT, check what the review flags, save. It uses plain text rules: no AI, no cost, and the text goes nowhere else.

## What it reads

- **Title and details:** the `Field / Specification` table or `Label: value` lines (category, station, yield, yield quantity and unit, prep and cook time, shelf life, hold life). A size in the title ("— 1 Qt") is dropped because the yield holds it. Time ranges use the longer end.
- **Ingredients:** a `Qty / Ingredient / Prep` table, copied as text or markdown, or a bulleted list.
- **Method:** one step per line, `Action — detail`. Numbered steps also work.
- **Critical / Food Safety, Storage, Allergens.**
- **Everything else** (equipment, notes, chat) is listed under "Not saved", since recipes have no field for it.

A copied chat can hold several recipes. The last one is opened, and the others can be picked.

## What it checks

| Check | What happens |
| --- | --- |
| Ingredient match | Accepted only for the same words in any order, or wording confirmed on an earlier import. Everything else is a best guess to confirm. |
| Unit | Must convert to the unit the ingredient is bought in (or the sub-recipe is made in). If the recipe gives two amounts, such as `2 cups (240 g)`, the one that converts is used. |
| Listed twice | A recipe holds an ingredient once. Repeats are added up, and the prep note keeps the split as percentages, which stay right when the recipe is scaled. |
| Allergens | Points out an allergen the recipe lists that no matched ingredient carries, and the reverse for the Big 9. It never clears a tag. |
| Yield | Points out a weight or volume yield larger than everything that went in. |
| Name | A name already in use must be changed. To change the recipe that has it, use **Update that recipe instead**. |

A new ingredient is added with no price, allergen or diet tags, so its recipe shows an estimate until it has a price, and Cleanup lists it for a label check.

Saving is one transaction and runs every check again. The changelog records new ingredients and lines left out. Confirmed wording is kept in `RecipeImportMatch`; merging duplicate ingredients moves it to the one that stays, and deleting an ingredient removes it.

## Updating a recipe you already have

Open the recipe and press **Paste an update** (`/recipes/import?update=<id>`), or paste as usual and press **Update that recipe instead** when the name is already in use. Paste the whole new version.

- **Shown before saving:** each ingredient reads "Was 16 lb", "New to this recipe" or "No change", and changed boxes show what the recipe says now.
- **Not in the paste:** ingredients the paste leaves out are listed as "Will be removed". **Keep it** leaves one as it is.
- **Blank in the paste:** anything the paste doesn't mention stays, including prep notes, the method and carried-over notes. The recipe also keeps its name unless you change it.
- **Yield:** converted to the recipe's own unit when it can be (4 gal becomes 512 fl oz), because the menu price and other recipes use that unit. A unit that breaks a recipe using this one is refused.
- **Allergens:** tags set by hand stay unless unticked. The review says which allergens the update adds or takes off.
- **Never touched:** lot code, menu price, hold life for labels, labor, diet, by-products, photo and where the recipe is used.

The version goes up by one, and the history lists every change with the old method. If the recipe was changed after the paste was read, the save is refused.

## Better matches from ChatGPT

**Set up ChatGPT for better matches** on the paste page has a download of ingredient and sub-recipe names with their units (no prices, vendors or codes) to add to ChatGPT's reference files, and a short set of rules for its instructions. Download it again after adding many ingredients.

## Code

`lib/recipes/import-parse.ts` (reading), `import-match.ts` (matching), `import-plan.ts` (units, repeats; shared by the review and the save), `import-checks.ts` (allergens, yield), `import-save.ts` (transaction), `import-changes.ts` (what an update changes; shared by the review and the save), `import-update.ts` (update transaction), `import-chatgpt.ts` (export and rules). Browser suites: `recipe-import`, `recipe-update`. The repository is public: keep real recipes out of the tests.
