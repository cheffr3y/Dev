import { parseDiet, type Diet } from "../recipes/diet";
import { parseAllergens } from "../recipes/allergens";

// Diet and milk suggestions for the Cleanup list. They are hints for a chef to accept, never saved on
// their own and never a label check. A diet is suggested only when every word of the name is a known
// plain product: one unknown word ("seasoned", "blend", "kit") and nothing is suggested.

export type LabelSuggestion = { diet: Diet | null; allergens: string[] };

const set = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

const SIZES = set("each ea ct count lb pound oz ounce gal gallon qt quart pt pint bag box case bunch pack pk bulk small medium large jumbo extra xl fresh organic local grade usda");

const PRODUCE = set(`apple apricot artichoke arugula asparagus avocado banana basil bean beet blackberry blueberry broccoli broccolini cabbage cantaloupe carrot
  cauliflower celeriac celery chard cherry chile chili chive cilantro corn cranberry cucumber dill eggplant endive escarole fennel fig fresno frisee garlic ginger grape
  grapefruit habanero honeydew jalapeno kale kiwi kohlrabi leek lemon lemongrass lettuce lime mango marjoram melon microgreen mint mushroom nectarine okra onion orange oregano
  papaya parsley parsnip pea peach pear pepper pineapple plum poblano pomegranate potato pumpkin radicchio radish raspberry rhubarb romaine rosemary rutabaga sage scallion
  serrano shallot shishito spinach sprout squash strawberry tarragon thyme tomatillo tomato turnip watercress watermelon yam zucchini`);
const PRODUCE_WORDS = set(`red yellow green white purple black gold golden pink sweet bell napa savoy iceberg bibb boston little gem heart head leaf leafy stalk stick floret crown
  clove bulb peeled trimmed whole sliced slice diced chopped shredded cut washed loose flat italian curly button cremini portobello shiitake oyster granny smith gala fuji
  honeycrisp navel valencia meyer key hass acorn butternut spaghetti delicata summer winter stem top root wild pearl cipollini vidalia spanish roma heirloom vine ripe hothouse
  english persian seedless russet yukon fingerling idaho new baby brussels swiss choy bok snap snow`);

const SPICES = set(`allspice anise basil bay caraway cardamom cayenne cinnamon clove coriander cumin dill fennel fenugreek garlic ginger juniper mace marjoram mustard nutmeg onion
  oregano paprika parsley pepper peppercorn rosemary saffron sage salt sumac tarragon thyme turmeric`);
const SPICE_WORDS = set(`ground whole seed powder powdered granulated flake leaf weed rubbed crushed cracked coarse fine medium grind black white pink green red smoked sweet hot star
  spanish hungarian mexican turkish ceylon dried dry stick berry kosher sea iodized table himalayan diamond crystal morton`);

const PLAIN_DAIRY = set("milk cream butter halfandhalf sweetcreambutter");
const PLAIN_DAIRY_WORDS = set("whole skim nonfat lowfat low fat reduced heavy light whipping manufacturing unsalted salted stick print solid pasteurized homogenized ultra vitamin a d aa dairy");

const MILK_WORDS = set(`milk cream creme butter buttermilk halfandhalf sweetcreambutter cheese cheddar mozzarella parmesan parmigiano reggiano provolone swiss gruyere gouda feta ricotta
  mascarpone brie camembert asiago romano pecorino manchego havarti muenster colby monterey queso cotija burrata neufchatel yogurt yoghurt kefir whey ghee`);
// "Milks", "butters" and "cheeses" that aren't dairy, and dairy-free versions.
const NOT_MILK = set(`plant vegan oat almond soy coconut rice cashew hemp pea macadamia hazelnut flax nut peanut cocoa margarine substitute alternative imitation analog non free tartar
  egg tofu violife daiya miyoko oatly silk`);

function wordsOf(name: string): string[] {
  return name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/half\s*(?:-|&|and|n|\s)+\s*half/g, "halfandhalf").replace(/sweet cream butter/g, "sweetcreambutter")
    .split(/[^a-z0-9]+/).filter((word) => word && !/\d/.test(word) && word !== "and");
}

// "tomatoes" → "tomato", "berries" → "berry", "leaves" → "leaf", "radishes" → "radish".
function known(word: string, ...lists: Set<string>[]): boolean {
  const forms = [word, word.replace(/s$/, ""), word.replace(/es$/, ""), word.replace(/ies$/, "y"), word.replace(/ves$/, "f")];
  return forms.some((form) => lists.some((list) => list.has(form)));
}

export function suggestLabel(item: { name: string; category: string; diet: string | null; allergens: string | null }): LabelSuggestion | null {
  const words = wordsOf(item.name), tagged = new Set(parseAllergens(item.allergens));
  const only = (nouns: Set<string>, others: Set<string>) => words.every((word) => known(word, nouns, others, SIZES));
  const nouns = (list: Set<string>) => words.filter((word) => known(word, list)).length;
  let diet: Diet | null = null;
  const allergens: string[] = [];

  if (/\b(produce|fruit|vegetable)s?\b/i.test(item.category)) {
    if (nouns(PRODUCE) && only(PRODUCE, PRODUCE_WORDS)) diet = "vegan";
  } else if (/\b(spice|seasoning|herb)s?\b/i.test(item.category)) {
    // Two spices in one name is a blend ("garlic salt"), and "mustard" alone may be the jarred kind.
    const cayenne = words.includes("cayenne") && words.includes("pepper") ? 1 : 0;
    const jarred = words.includes("mustard") && !words.some((word) => known(word, set("seed powder ground dry")));
    if (nouns(SPICES) - cayenne === 1 && only(SPICES, SPICE_WORDS) && !jarred) diet = "vegan";
  } else if (/\bdairy\b/i.test(item.category) && nouns(MILK_WORDS) && !nouns(NOT_MILK)) {
    allergens.push("milk");
    if (nouns(PLAIN_DAIRY) && only(PLAIN_DAIRY, PLAIN_DAIRY_WORDS)) diet = "vegetarian";
  }

  // Tags someone already put on the ingredient win over a guess from its name.
  if (parseDiet(item.diet)) diet = null;
  const animal = diet === "vegan" ? ["milk", "eggs", "fish", "shellfish"] : ["fish", "shellfish"];
  if (diet && animal.some((key) => tagged.has(key))) diet = null;
  const missing = allergens.filter((key) => !tagged.has(key));
  return diet || missing.length ? { diet, allergens: missing } : null;
}
