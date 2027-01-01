// What the Recipes tab shows: the vegetables in season with a couple of recipes for each, and the recipes saved
// for one day that are a good idea now. It asks no one else: Cookidoo's picks come separately, from seasonal.ts.
import { listDislikes, mentions } from "./dislikes";
import { HOUSE_RECIPES, type HouseRecipe } from "./house-recipes";
import { getKitchen, type Kitchen } from "./kitchen";
import { listPlan, listRecipes, type Recipe } from "./meals";
import { featured, inSeason, liked, mondayOf, seasonOfWeek, weekNumber } from "./seasonal";
import { listSomeday } from "./someday";
import { listStock, type StockItem } from "./stock";

/** Nothing ticked means an ordinary kitchen, so everything is shown. */
const canCook = (recipe: HouseRecipe, { equipment }: Kitchen) =>
  !equipment.length || recipe.equipment.every((tool) => equipment.includes(tool));

/** Two recipes for the vegetable, a saved one of the user's first. */
function ideasFor(vegetable: string, saved: Recipe[], house: HouseRecipe[], week: number) {
  const own = saved.filter((r) => mentions(r.name, vegetable));
  const mine = own.length ? [own[week % own.length]!] : [];
  // Only the one already taken is left out: a saved copy of another may not name the vegetable, and would vanish.
  const names = new Set(mine.map((r) => r.name.toLowerCase()));
  const others = house.filter((r) => r.vegetable === vegetable && !names.has(r.name.toLowerCase()));
  return [...mine, ...others].slice(0, 2);
}

/** Everyday things that are no reason to suggest a dish. */
const STAPLE = /\b(salt|pepper|oil|water|butter|milk|flour|sugar|vinegar|stock|garlic|onions?)\b/i;
/** In the shops the whole year, so no reason either. */
const ALL_YEAR = new Set(["carrot"]);

/** Why this is a good time for a saved recipe, with a score to put the best first. */
export function reasons(recipe: Recipe, date: string, stock: StockItem[]): { score: number; why: string[] } {
  const text = `${recipe.name}\n${recipe.ingredients}`;
  const why: string[] = [];
  let score = 0;
  const soon = new Date(Date.parse(date) + 7 * 86_400_000).toISOString().slice(0, 10);
  const had = stock.filter((s) => !STAPLE.test(s.name) && mentions(text, s.name) && (!s.expires || s.expires >= date));
  const expiring = had.filter((s) => s.expires && s.expires <= soon);
  if (expiring.length) {
    why.push(`Uses your ${expiring[0]!.name.toLowerCase()} before its date`);
    score += 4;
  } else if (had.length) {
    why.push(`You have ${had.slice(0, 2).map((s) => s.name.toLowerCase()).join(" and ")}`);
    score += Math.min(had.length, 2);
  }
  const season = inSeason(date);
  const seasonal = [...season.vegetables, ...season.fruit].filter((food) => !ALL_YEAR.has(food) && mentions(text, food));
  if (seasonal.length) {
    why.push(`${seasonal[0]![0]!.toUpperCase()}${seasonal[0]!.slice(1)} in season`);
    score += 2;
  }
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  if ((recipe.minutes ?? 0) > 60 && (day === 0 || day >= 5)) {
    why.push("Time for a long cook at the weekend");
    score += 1;
  }
  return { score, why };
}

export async function ideas(db: D1Database, date: string) {
  const week = mondayOf(date);
  const [kitchen, disliked, recipes, stock, someday, upcoming] = await Promise.all([
    getKitchen(db),
    listDislikes(db),
    listRecipes(db),
    listStock(db),
    listSomeday(db),
    listPlan(db, date),
  ]);
  const welcome = recipes.filter((r) => liked(r, disliked));
  const house = HOUSE_RECIPES.filter((r) => canCook(r, kitchen) && liked(r, disliked));
  const first = featured(week, disliked);
  const inOrder = [...first, ...seasonOfWeek(week).vegetables.filter((v) => !first.includes(v))];
  const vegetables = inOrder
    .filter((v) => !disliked.some((d) => d.kind === "ingredient" && mentions(v, d.name)))
    .map((name) => ({ name, featured: first.includes(name), ideas: ideasFor(name, welcome, house, weekNumber(week)) }));
  const planned = new Map<string, string>();
  for (const meal of upcoming) if (meal.recipeId && !planned.has(meal.recipeId)) planned.set(meal.recipeId, meal.date);
  const oneDay = someday
    .flatMap((id) => welcome.filter((r) => r.id === id))
    .map((recipe) => ({ recipe, planned: planned.get(recipe.id) ?? null, ...reasons(recipe, date, stock) }))
    .sort((a, b) => Number(Boolean(a.planned)) - Number(Boolean(b.planned)) || b.score - a.score);
  return { week, vegetables, oneDay };
}
