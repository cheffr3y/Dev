# Recipe import (admin)

Recipes written with an outside agent come in through **Recipes → Import recipe**
(`/recipes/import`, also in ⌘K as "Import Recipe"). Admins only for now; managers
and staff are sent away from the page and the catalog download.

## The workflow

1. Write and review the recipe with your recipe agent, in its usual layout
   (name, description, Field/Specification table, Ingredients table, Method,
   Critical / Food Safety, Storage Instructions, Allergens).
2. Once you approve it, paste it into the **import GPT**. It answers with one JSON
   block (and maybe a one-line `Check:` note).
3. Paste that whole answer into the import page and choose **Review import**.
4. Review each ingredient line:
   - **Matched**: same name as a catalog ingredient.
   - **Likely match — check**: same words in another order or plural ("Onion, Yellow" = "Yellow Onions").
   - **Did you mean…**: similar names. Nothing is picked for you; choose one,
     or switch the line to **Create new**.
   - **Create new**: makes an unpriced ingredient (cost 0). It appears in Cleanup
     until a price is entered. Set its category and the unit you buy it by.
   - **Skip**: leaves the line out (recorded in the recipe's changelog).
   - Quantity and unit can be changed. A unit that can't convert to the
     ingredient's purchase unit blocks the import, the same rule as the recipe editor.
5. Link sub-recipes to existing house recipes, or leave them out.
6. **Import recipe** creates everything in one transaction and opens the new recipe.
   The changelog entry "Recipe imported" lists new and skipped ingredients.

Importing never changes an existing recipe. If the name already exists, the page
warns you, and importing makes a second recipe.

## Setting up the import GPT (ChatGPT custom GPT)

1. In ChatGPT: **Explore GPTs → Create → Configure**. Name it, for example, "Recipe → Import JSON".
2. On the import page, open **Set up the import GPT**, choose **Copy GPT
   instructions**, and paste them into the GPT's **Instructions** box.
   (They're about 7,100 characters. Custom GPT instructions have a limit of
   about 8,000 characters; check the limit in the editor before adding your own rules.)
3. Choose **Download catalog list** and upload the file under **Knowledge**. It lists
   ingredient names (with purchase units) and house recipes, with no costs or
   vendors. With it, the GPT uses your exact names, so most lines match
   automatically. Re-download and replace it as the catalog grows.
4. Turn off web browsing, image generation and code tools; the GPT only transcribes.

The instructions live in `lib/recipes/recipe-import-prompt.ts`, with the Garlic
Aioli recipe as the worked example. If the format changes, update the
instructions there and paste them into the GPT again.

## Where each part of the recipe card goes

| Recipe card | App field |
| --- | --- |
| Name | Name |
| Category / Station | Category (closest app category) / Station |
| Yield | Yield qty + unit |
| Prep / Cook Time | Prep / cook minutes |
| Active time | Production person-minutes (one cook assumed) |
| Shelf Life | Shelf life text; its day count → Hold life (days), display-only |
| Hold Life (holding instruction) | First line of Storage |
| Storage Instructions | Storage |
| Critical / Food Safety | Critical notes (HACCP) |
| Allergens stated as present | Recipe allergens (added to those inherited from ingredients) |
| "Check the label for…" lines | Notes, not tagged |
| Ingredients table | Ingredient lines; per-run amounts and prep words → prep note |
| Method ("Action — detail") | Method steps |
| Description, Venue / Application, Equipment, Batch Size, Total time, closing remarks | Notes block after the method (`— Notes —`); recipe cards print it as notes |

## The JSON format (`culinary-ops.recipe.v1`)

Required: `name`, `yield {qty, unit}`, and at least one ingredient. Everything else
is optional or null. The page also accepts common spellings (`quantity`, `steps`,
`sub_recipes`, `"yield": "2 quarts"`, fractions like `"1 1/2"`), so small drifts
in the GPT's output don't fail the import. See `RECIPE_IMPORT_EXAMPLE` in
`lib/recipes/recipe-import-prompt.ts` for a complete example.
