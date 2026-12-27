// Turns Cookidoo's long answers into the short ones Claude reads.
import type { CookidooEnv } from "./env";

type Quantity = { value?: number; from?: number; to?: number } | null;
type Ingredient = {
  ingredientNotation: string;
  quantity?: Quantity;
  unitNotation?: string | null;
  preparation?: string | null;
  isOwned?: boolean;
};

export type RecipeDetails = {
  id: string;
  title: string;
  difficulty?: string;
  descriptiveAssets?: { square?: string; portrait?: string; landscape?: string }[];
  servingSize?: { quantity?: Quantity };
  times?: { type: string; quantity?: Quantity }[];
  recipeIngredientGroups?: { recipeIngredients?: Ingredient[] }[];
  nutritionGroups?: {
    recipeNutritions?: { unitNotation?: string; nutritions?: { type: string; number: number }[] }[];
  }[];
};

export type ShoppingList = {
  recipes?: { id: string; title: string; recipeIngredientGroups?: Ingredient[] }[];
  customerRecipes?: { id: string; title: string; recipeIngredientGroups?: Ingredient[] }[];
  additionalItems?: { name: string; isOwned?: boolean }[];
};

export type Week = {
  myDays?: {
    id: string;
    recipes?: { id: string; title: string; totalTime?: number }[];
    customerRecipeIds?: string[];
  }[];
};

export type Collection = { title: string; chapters?: { recipes?: { id: string; title: string }[] }[] };

export const recipeUrl = (env: CookidooEnv, id: string) => `${env.COOKIDOO_URL}/recipes/recipe/${env.COOKIDOO_LANGUAGE}/${id}`;

const minutes = (seconds: number | null | undefined) => (seconds ? Math.round(seconds / 60) : undefined);

/** One ingredient as a line, such as "200 g red lentils, rinsed". */
export function line(item: Ingredient): string {
  const q = item.quantity;
  const amount = q?.value ? `${q.value}` : q?.from && q.to ? `${q.from}-${q.to}` : "";
  const text = [amount, amount ? item.unitNotation : "", item.ingredientNotation].filter(Boolean).join(" ");
  return item.preparation ? `${text}, ${item.preparation}` : text;
}

/** The fields match what the meal planner's save_recipes takes. The method is left out on purpose. */
export function recipe(env: CookidooEnv, details: RecipeDetails) {
  const time = (type: string) => minutes(details.times?.find((t) => t.type === type)?.quantity?.value);
  const portion = details.nutritionGroups?.[0]?.recipeNutritions?.[0];
  const nutrient = (type: string) => {
    const found = portion?.nutritions?.find((n) => n.type.toLowerCase() === type);
    return found ? Math.round(found.number) : undefined;
  };
  return {
    id: details.id,
    name: details.title,
    url: recipeUrl(env, details.id),
    servings: details.servingSize?.quantity?.value,
    minutes: time("totalTime"),
    active_minutes: time("activeTime"),
    difficulty: details.difficulty,
    kcal: nutrient("kcal"),
    protein: nutrient("protein"),
    nutrition_per: portion?.unitNotation,
    ingredients: (details.recipeIngredientGroups ?? []).flatMap((g) => g.recipeIngredients ?? []).map(line).join("\n"),
  };
}
