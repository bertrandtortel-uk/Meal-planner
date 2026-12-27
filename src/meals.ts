// The weekly meal plan, saved recipes and what the user likes to eat. Claude plans over MCP; the app shows and edits.
import { z } from "zod";
import { date, id, name, note, UserError } from "./validate";

const lines = z.string().trim().max(3000, "Keep it under 3,000 characters.").default("");

export const MEALS = ["Lunch", "Dinner", "Snack", "Baking", "Dessert"] as const;
/** Planned on Saturdays and Sundays only. */
export const WEEKEND_MEALS: readonly string[] = ["Baking", "Dessert"];

export const fitsDay = (meal: string, date: string) =>
  !WEEKEND_MEALS.includes(meal) || [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());

function requireDay({ meal, date }: { meal: string; date: string }): void {
  if (!fitsDay(meal, date)) throw new UserError(`${meal} is planned on Saturdays and Sundays only.`);
}

export const nutrients = {
  kcal: z.number().int("Enter whole calories.").min(0, "Enter 0 or more.").max(10000, "That is more than 10,000 kcal."),
  protein: z.number().min(0, "Enter 0 or more.").max(1000, "That is more than 1000 g."),
};

export const recipeInput = z.object({
  id,
  name,
  url: z
    .string()
    .trim()
    .max(500, "That link is too long.")
    .regex(/^(https?:\/\/\S+)?$/, "Start the link with https://")
    .default(""),
  servings: z.number().int().min(1).max(50).nullable().default(null),
  minutes: z.number().int().min(1).max(1440).nullable().default(null),
  /** Per serving. */
  kcal: nutrients.kcal.nullable().default(null),
  protein: nutrients.protein.nullable().default(null),
  /** One ingredient a line, with its amount, for all the servings. */
  ingredients: lines,
  method: lines,
});

export const plannedInput = z.object({
  id,
  date,
  meal: z.enum(MEALS),
  title: name,
  recipeId: id.nullable().default(null),
  /** For one person. Null uses the recipe's figure. */
  kcal: nutrients.kcal.nullable().default(null),
  protein: nutrients.protein.nullable().default(null),
  /** Only for a dish with no saved recipe. */
  ingredients: lines,
  note,
});

export const preferencesInput = z.object({ preferences: lines, toUse: lines });

export type Recipe = z.output<typeof recipeInput> & { source: "app" | "claude" };
export type Preferences = z.output<typeof preferencesInput>;
export type PlannedMeal = {
  id: string;
  date: string;
  meal: (typeof MEALS)[number];
  title: string;
  recipeId: string | null;
  /** The figures to show: the meal's own, or else the recipe's. */
  kcal: number | null;
  protein: number | null;
  ownKcal: number | null;
  ownProtein: number | null;
  ingredients: string;
  note: string;
  source: "app" | "claude";
};

const RECIPE_COLUMNS = ["name", "url", "servings", "minutes", "kcal", "protein", "ingredients", "method"] as const;

export async function listRecipes(db: D1Database): Promise<Recipe[]> {
  const { results } = await db
    .prepare(`SELECT id, ${RECIPE_COLUMNS.join(", ")}, source FROM recipes ORDER BY name COLLATE NOCASE`)
    .all<Recipe>();
  return results;
}

/** Adds the recipe, or updates it if the id exists. What the user saves counts as theirs from then on. */
export async function saveRecipe(db: D1Database, recipe: z.output<typeof recipeInput>, source: Recipe["source"]): Promise<void> {
  const taken = await db.prepare("SELECT 1 FROM recipes WHERE name = ? AND id <> ?").bind(recipe.name, recipe.id).first();
  if (taken) throw new UserError(`There is already a recipe called ${recipe.name}.`);
  const columns = [...RECIPE_COLUMNS, "source"];
  await db
    .prepare(
      `INSERT INTO recipes (id, ${columns.join(", ")}) VALUES (?${", ?".repeat(columns.length)})
       ON CONFLICT (id) DO UPDATE SET ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}`,
    )
    .bind(recipe.id, ...RECIPE_COLUMNS.map((c) => recipe[c]), source)
    .run();
}

/**
 * Claude's way in: adds a recipe, or updates one with the same name. On a recipe the user saved, it only fills
 * in what was left blank.
 */
export async function mergeRecipe(db: D1Database, recipe: z.output<typeof recipeInput>): Promise<string> {
  const found = (await listRecipes(db)).find((r) => r.name.toLowerCase() === recipe.name.toLowerCase());
  if (!found) {
    await saveRecipe(db, recipe, "claude");
    return `Saved ${recipe.name}.`;
  }
  const blank = (value: unknown) => value === null || value === "";
  const merged = { ...found };
  for (const column of RECIPE_COLUMNS) {
    if (column === "name" || blank(recipe[column])) continue;
    if (found.source === "claude" || blank(found[column])) Object.assign(merged, { [column]: recipe[column] });
  }
  await saveRecipe(db, merged, found.source);
  return found.source === "claude"
    ? `Updated ${found.name}.`
    : `${found.name} is the user's own recipe: filled in only what was blank.`;
}

/** Planned meals keep their names, but lose the link to the recipe. */
export async function deleteRecipe(db: D1Database, recipeId: string): Promise<void> {
  await db.prepare("DELETE FROM recipes WHERE id = ?").bind(recipeId).run();
}

/** In date order, then lunch to dessert. The date range is inclusive. Breakfasts saved before are kept but not shown. */
export async function listPlan(db: D1Database, from = "0000-01-01", to = "9999-12-31"): Promise<PlannedMeal[]> {
  const order = MEALS.map((meal, i) => `WHEN '${meal}' THEN ${i}`).join(" ");
  const { results } = await db
    .prepare(
      `SELECT p.id, p.date, p.meal, p.title, p.recipe_id AS recipeId, coalesce(p.kcal, r.kcal) AS kcal,
         coalesce(p.protein, r.protein) AS protein, p.kcal AS ownKcal, p.protein AS ownProtein, p.ingredients, p.note,
         p.source
       FROM planned_meals p LEFT JOIN recipes r ON r.id = p.recipe_id
       WHERE p.date BETWEEN ? AND ? AND p.meal IN ('${MEALS.join("', '")}') ORDER BY p.date, CASE p.meal ${order} END LIMIT 200`,
    )
    .bind(from, to)
    .all<PlannedMeal>();
  return results;
}

const PLANNED_COLUMNS = `id, date, meal, title, recipe_id, kcal, protein, ingredients, note, source`;
const plannedValues = (p: z.output<typeof plannedInput>, source: PlannedMeal["source"]) => [
  p.id, p.date, p.meal, p.title, p.recipeId, p.kcal, p.protein, p.ingredients, p.note, source,
];

async function requireRecipe(db: D1Database, recipeId: string | null): Promise<void> {
  if (recipeId && !(await db.prepare("SELECT 1 FROM recipes WHERE id = ?").bind(recipeId).first())) {
    throw new UserError("That recipe has been deleted.");
  }
}

/** A meal the user adds or edits in the app. One meal of each kind a day. */
export async function savePlanned(db: D1Database, meal: z.output<typeof plannedInput>): Promise<void> {
  requireDay(meal);
  await requireRecipe(db, meal.recipeId);
  const taken = await db
    .prepare("SELECT title FROM planned_meals WHERE date = ? AND meal = ? AND id <> ?")
    .bind(meal.date, meal.meal, meal.id)
    .first<string>("title");
  if (taken) throw new UserError(`That ${meal.meal.toLowerCase()} already has ${taken}. Change or remove it first.`);
  await db
    .prepare(
      `INSERT INTO planned_meals (${PLANNED_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET date = excluded.date, meal = excluded.meal, title = excluded.title,
         recipe_id = excluded.recipe_id, kcal = excluded.kcal, protein = excluded.protein,
         ingredients = excluded.ingredients, note = excluded.note, source = excluded.source`,
    )
    .bind(...plannedValues(meal, "app"))
    .run();
}

/**
 * Claude's way in: fills each date and meal, replacing what it planned there before. Meals the user put in are
 * kept unless replaceMine is set. Returns the meals that were kept.
 */
export async function planMeals(
  db: D1Database,
  meals: z.output<typeof plannedInput>[],
  replaceMine: boolean,
): Promise<z.output<typeof plannedInput>[]> {
  meals.forEach(requireDay);
  if (new Set(meals.map((m) => `${m.date} ${m.meal}`)).size < meals.length) {
    throw new UserError("Each date and meal can only be given once. Put a second dish in the same title.");
  }
  const results = await db.batch(
    meals.map((meal) =>
      db
        .prepare(
          `INSERT INTO planned_meals (${PLANNED_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (date, meal) DO UPDATE SET id = excluded.id, title = excluded.title,
             recipe_id = excluded.recipe_id, kcal = excluded.kcal, protein = excluded.protein,
             ingredients = excluded.ingredients, note = excluded.note, source = excluded.source
           WHERE planned_meals.source = 'claude' OR ?`,
        )
        .bind(...plannedValues(meal, "claude"), replaceMine ? 1 : 0),
    ),
  );
  return meals.filter((_, i) => !results[i]!.meta.changes);
}

export async function deletePlanned(db: D1Database, plannedId: string): Promise<void> {
  await db.prepare("DELETE FROM planned_meals WHERE id = ?").bind(plannedId).run();
}

export async function getPreferences(db: D1Database): Promise<Preferences> {
  const row = await db.prepare("SELECT preferences, to_use AS toUse FROM meal_preferences WHERE id = 1").first<Preferences>();
  return row ?? { preferences: "", toUse: "" };
}

export async function savePreferences(db: D1Database, { preferences, toUse }: Preferences): Promise<void> {
  await db
    .prepare(
      `INSERT INTO meal_preferences (id, preferences, to_use) VALUES (1, ?, ?)
       ON CONFLICT (id) DO UPDATE SET preferences = excluded.preferences, to_use = excluded.to_use`,
    )
    .bind(preferences, toUse)
    .run();
}
