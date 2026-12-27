// This week's recipes, picked from Cookidoo by what is in season in the UK. No paid API is involved.
import { cookidoo } from "./cookidoo/api";
import type { CookidooEnv } from "./cookidoo/env";
import { recipe, type RecipeDetails } from "./cookidoo/shapes";
import { type Dislike, listDislikes, mentions } from "./dislikes";

// UK produce that is in season or coming out of store, by month (1 to 12).
const VEGETABLES: [string, number[]][] = [
  ["asparagus", [4, 5, 6]],
  ["aubergine", [7, 8, 9, 10]],
  ["beetroot", [1, 6, 7, 8, 9, 10, 11, 12]],
  ["broad bean", [6, 7, 8]],
  ["broccoli", [6, 7, 8, 9, 10]],
  ["Brussels sprout", [1, 2, 11, 12]],
  ["butternut squash", [1, 9, 10, 11, 12]],
  ["carrot", [1, 2, 6, 7, 8, 9, 10, 11, 12]],
  ["cauliflower", [1, 2, 3, 4, 9, 10, 11, 12]],
  ["celeriac", [1, 2, 3, 9, 10, 11, 12]],
  ["courgette", [6, 7, 8, 9]],
  ["cucumber", [5, 6, 7, 8, 9]],
  ["fennel", [6, 7, 8, 9]],
  ["green bean", [7, 8, 9]],
  ["kale", [1, 2, 3, 9, 10, 11, 12]],
  ["leek", [1, 2, 3, 9, 10, 11, 12]],
  ["new potato", [5, 6, 7]],
  ["parsnip", [1, 2, 3, 9, 10, 11, 12]],
  ["pea", [6, 7, 8, 9]],
  ["pumpkin", [9, 10, 11]],
  ["purple sprouting broccoli", [2, 3, 4]],
  ["radish", [4, 5, 6, 7]],
  ["red cabbage", [1, 2, 10, 11, 12]],
  ["spinach", [4, 5, 6, 7, 8, 9]],
  ["spring green", [3, 4, 5]],
  ["spring onion", [4, 5, 6, 7]],
  ["swede", [1, 2, 3, 10, 11, 12]],
  ["sweetcorn", [8, 9]],
  ["tomato", [6, 7, 8, 9, 10]],
  ["watercress", [4, 5, 6, 7, 8, 9]],
];
const FRUIT: [string, number[]][] = [
  ["apple", [1, 2, 3, 8, 9, 10, 11, 12]],
  ["blackberry", [8, 9, 10]],
  ["blackcurrant", [7, 8]],
  ["cherry", [6, 7, 8]],
  ["cranberry", [11, 12]],
  ["gooseberry", [6, 7]],
  ["pear", [1, 2, 9, 10, 11, 12]],
  ["plum", [8, 9, 10]],
  ["raspberry", [6, 7, 8, 9]],
  ["rhubarb", [1, 2, 3, 4, 5, 6]],
  ["strawberry", [5, 6, 7, 8, 9]],
];

export function inSeason(date: string): { vegetables: string[]; fruit: string[] } {
  const month = Number(date.slice(5, 7));
  const names = (table: typeof VEGETABLES) => table.filter(([, months]) => months.includes(month)).map(([name]) => name);
  return { vegetables: names(VEGETABLES), fruit: names(FRUIT) };
}

export type SeasonalRecipe = {
  name: string;
  url: string;
  servings: number | null;
  minutes: number | null;
  kcal: number | null;
  protein: number | null;
  ingredients: string;
};
export type Pick = SeasonalRecipe & { produce: string };

const VEGETABLE_PICKS = 4;
const FRUIT_PICKS = 2;
/** Recipes read for each food, so that there is another to show if one is disliked. */
const CANDIDATES = 3;

export function liked(found: { name: string; ingredients: string }, disliked: Dislike[]): boolean {
  return !disliked.some((d) =>
    d.kind === "recipe"
      ? d.name.trim().toLowerCase() === found.name.toLowerCase()
      : mentions(`${found.name}\n${found.ingredients}`, d.name),
  );
}

export const mondayOf = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

export const weekNumber = (monday: string) => Math.floor(Date.parse(monday) / (7 * 86_400_000));

/** Moves the start of the list on by some places, so that each week begins somewhere else. */
const rotate = <T>(list: T[], by: number) => list.map((_, i) => list[(i + by) % list.length]!);

// Cookidoo's category numbers. Vegetables come as meals: starters, soups, pasta and rice, mains and savoury bakes,
// not side dishes or dips. Fruit comes as puddings and sweet bakes.
const categories = (numbers: number[]) => numbers.map((n) => `VrkNavCategory-RPF-${String(n).padStart(3, "0")}`).join(",");
const MEALS_ONLY = categories([1, 2, 3, 4, 5, 6, 7, 12]);
const SWEET = categories([11, 13]);

/** Titles that are not something to eat as a meal or a pudding. */
const NOT_A_DISH =
  /\b(jam|jelly|chutney|pickled?|syrup|cordial|juice|smoothie|milkshake|cocktail|mocktail|dip|hummus|stuffing|months?|margarita|daiquiri|gin|vodka|rum|liqueur|cider|fizz|paste|sauce|dressing|baby|pur[ée]e|chips)\b|saut[ée]ing|\(\d+ ?g\)/i;

type Hit = { id: string; title?: string; rating?: number; numberOfRatings?: number };

/** Well rated Cookidoo recipes with the food in their name, a different few each week. */
async function findRecipes(env: CookidooEnv, food: string, week: number, category: string): Promise<SeasonalRecipe[]> {
  const found = await cookidoo<{ data?: Hit[] }>(env, "search", {
    anonymous: true,
    query: { query: food, categories: category, languages: env.COOKIDOO_LANGUAGE.split("-")[0], limit: "20" },
  });
  const score = (h: Hit) => (h.rating ?? 0) * Math.log(1 + (h.numberOfRatings ?? 0));
  const names = new Set<string>();
  const good = (found.data ?? [])
    .filter((h) => mentions(h.title ?? "", food) && !NOT_A_DISH.test(h.title!) && (h.rating ?? 0) >= 4 && (h.numberOfRatings ?? 0) >= 5)
    // The same dish is often listed more than once.
    .filter((h) => !names.has(h.title!.toLowerCase()) && names.add(h.title!.toLowerCase()))
    .sort((a, b) => score(b) - score(a))
    .slice(0, 9);
  const recipes: SeasonalRecipe[] = [];
  // One at a time, to go easy on Cookidoo.
  for (const hit of rotate(good, week % (good.length || 1)).slice(0, CANDIDATES)) {
    const read = recipe(env, await cookidoo<RecipeDetails>(env, "recipe", { id: hit.id, anonymous: true }));
    // Some figures are for 100 g or the whole dish, which would mislead the day's totals.
    const perServing = /portion|serving/i.test(read.nutrition_per ?? "");
    recipes.push({
      name: read.name.slice(0, 80),
      url: read.url,
      servings: read.servings ?? null,
      minutes: read.minutes ?? null,
      kcal: perServing ? (read.kcal ?? null) : null,
      protein: perServing ? (read.protein ?? null) : null,
      ingredients: read.ingredients.slice(0, 3000),
    });
  }
  return recipes;
}

/** What Cookidoo offered is kept for the week, so the picks stay the same and it is asked only once. */
async function candidates(env: CookidooEnv, monday: string, food: string, category: string): Promise<SeasonalRecipe[]> {
  const kept = await env.DB.prepare("SELECT recipes FROM seasonal_recipes WHERE week = ? AND food = ?")
    .bind(monday, food)
    .first<string>("recipes");
  if (kept) return JSON.parse(kept) as SeasonalRecipe[];
  const recipes = await findRecipes(env, food, weekNumber(monday), category);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM seasonal_recipes WHERE week < date(?, '-28 days')").bind(monday),
    env.DB.prepare("INSERT OR REPLACE INTO seasonal_recipes (week, food, recipes) VALUES (?, ?, ?)")
      .bind(monday, food, JSON.stringify(recipes)),
  ]);
  return recipes;
}

/** What is in season for the week starting on the Monday: the month most of the week falls in. */
export const seasonOfWeek = (week: string) => inSeason(new Date(Date.parse(week) + 3 * 86_400_000).toISOString().slice(0, 10));

/** Foods not disliked, starting somewhere else each week. */
function inTurn(foods: string[], disliked: Dislike[], week: string, wanted: number): string[] {
  const welcome = foods.filter((food) => !disliked.some((d) => d.kind === "ingredient" && mentions(food, d.name)));
  return rotate(welcome, (weekNumber(week) * wanted) % (welcome.length || 1));
}

/** The vegetables to show first this week. */
export const featured = (week: string, disliked: Dislike[]) =>
  inTurn(seasonOfWeek(week).vegetables, disliked, week, VEGETABLE_PICKS).slice(0, VEGETABLE_PICKS);

/** The picks for the week of the date: a few seasonal vegetables and fruit, each with one recipe. */
export async function seasonalPicks(
  env: CookidooEnv,
  date: string,
): Promise<{ week: string; vegetables: string[]; fruit: string[]; picks: Pick[] }> {
  const week = mondayOf(date);
  const disliked = await listDislikes(env.DB);
  const season = seasonOfWeek(week);
  const picks: Pick[] = [];
  const shown = new Set<string>();
  let failure: unknown;
  for (const [foods, wanted, category] of [
    [season.vegetables, VEGETABLE_PICKS, MEALS_ONLY],
    [season.fruit, FRUIT_PICKS, SWEET],
  ] as const) {
    let count = 0;
    let tried = 0;
    // A food with nothing suitable gives its place to the next, within limits.
    for (const food of inTurn(foods, disliked, week, wanted)) {
      if (count === wanted || tried === wanted + 2) break;
      tried++;
      try {
        const pick = (await candidates(env, week, food, category)).find((r) => !shown.has(r.url) && liked(r, disliked));
        if (!pick) continue;
        shown.add(pick.url);
        picks.push({ produce: food, ...pick });
        count++;
      } catch (error) {
        failure = error;
      }
    }
  }
  if (!picks.length && failure) throw failure;
  return { week, ...season, picks };
}
