// The app's "Plan with Claude" button: fills the empty meals of a week through the Claude API.
// Two calls to Claude, with our own Cookidoo search between them, so the cost is bounded and links are never made up:
// 1. Claude chooses what to search for. 2. Claude plans from the recipes found.
import { z } from "zod";
import { type AiEnv, askClaude } from "./ai";
import { cookidoo } from "./cookidoo/api";
import type { CookidooEnv } from "./cookidoo/env";
import { recipe as readRecipe, type RecipeDetails } from "./cookidoo/shapes";
import { type Dislike, listDislikes } from "./dislikes";
import { describeKitchen, getKitchen, hasThermomix, type Kitchen, kitchenRules } from "./kitchen";
import { describePeople, listPeople } from "./people";
import {
  fitsDay,
  getPreferences,
  listPlan,
  listRecipes,
  MEALS,
  nutrients,
  type PlannedMeal,
  plannedInput,
  planMeals,
  type Recipe,
  recipeInput,
  WEEKEND_MEALS,
} from "./meals";
import { inSeason, liked } from "./seasonal";
import { listSomeday } from "./someday";
import { describeStock, listStock } from "./stock";
import { date, UserError } from "./validate";

export type GenerateEnv = AiEnv & CookidooEnv;

/** How a method of Claude's own is written, here and through the connector. */
export const METHOD_STYLE =
  "detailed numbered steps, one a line, that a beginner can follow: how to prepare and cut each ingredient, the equipment, heat or temperature, the time for each step and how to tell it is done";

const isCookidoo = (url: string) => /^https?:\/\/([\w-]+\.)*cookidoo\./i.test(url);

const SEARCHES = 8;
const PER_SEARCH = 3;
/** Each one is a request to Cookidoo, and a free Worker may make 50 in all. */
const CANDIDATES = 18;

export const WISHES = ["Quick", "Healthy", "High protein", "Use up stock", "From one day list"] as const;
const DAY_KINDS = {
  quick: "quick, 30 minutes or less in all",
  cook: "they have time to cook: something more involved is welcome",
  out: "out for dinner",
} as const;

export const generateInput = z
  .object({
    from: date,
    to: date,
    meals: z.array(z.enum(MEALS)).min(1, "Choose at least one meal."),
    /** What they want of this week, and of single days. */
    wishes: z.array(z.enum(WISHES)).default([]),
    note: z.string().trim().max(500, "Keep the note under 500 characters.").default(""),
    days: z.record(date, z.enum(["quick", "cook", "out"])).default({}),
  })
  .refine((v) => v.from <= v.to && addDays(v.from, 6) >= v.to, "Plan at most a week at a time.");

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });

const system = (kitchen: Kitchen) =>
  [
    "You plan meals for one user of their meal planner app. They shop at Tesco in the UK.",
    kitchenRules(kitchen),
    "Follow their preferences, use up what they list, never serve what they dislike, and vary the dishes.",
    "Leftovers are fine for lunch when that suits the preferences: say so in the note.",
    "kcal and protein are for one serving.",
  ].join(" ");

const searchPlan = z.object({
  searches: z.array(z.string()).describe(`Up to ${SEARCHES} short Cookidoo searches in English, such as "leek potato soup"`),
});

const weekPlan = z.object({
  meals: z.array(
    z.object({
      date: z.string(),
      meal: z.enum(MEALS),
      from: z.enum(["cookidoo", "saved", "own"]),
      recipe: z.string().describe("The Cookidoo id, or the saved recipe's exact name. Empty for own"),
      title: z.string().describe("Name of the dish"),
      kcal: z.number().describe("For one person"),
      protein: z.number().describe("Grams for one person"),
      ingredients: z.string().describe("Only for own: one a line with amounts for one, or for all the portions of a bake or dessert. Otherwise empty"),
      method: z
        .string()
        .describe(`Only for own dishes that are cooked: ${METHOD_STYLE}. Otherwise empty`),
      note: z.string().describe("Short, or empty"),
      minutes: z.number().optional().describe("Only for own: total time, preparation included"),
      servings: z.number().optional().describe("Only for own Baking or Dessert: how many portions the ingredients make"),
    }),
  ),
});

type Found = ReturnType<typeof readRecipe>;

/** Searches Cookidoo and reads the best hits. Anything Cookidoo does not answer is left out. */
async function findRecipes(env: CookidooEnv, searches: string[]): Promise<Found[]> {
  const hits: string[][] = [];
  for (const query of searches.slice(0, SEARCHES)) {
    try {
      const found = await cookidoo<{ data?: { id: string }[] }>(env, "search", {
        anonymous: true,
        query: { query: query.slice(0, 100), languages: env.COOKIDOO_LANGUAGE.split("-")[0], limit: "10" },
      });
      hits.push((found.data ?? []).slice(0, PER_SEARCH).map((h) => h.id));
    } catch (error) {
      console.error("Cookidoo search", error);
    }
  }
  // The first hit of every search, then the second, so that no search is crowded out.
  const ids = new Set<string>();
  for (let i = 0; i < PER_SEARCH; i++) for (const list of hits) if (list[i]) ids.add(list[i]!);
  const recipes: Found[] = [];
  for (const id of [...ids].slice(0, CANDIDATES)) {
    try {
      recipes.push(readRecipe(env, await cookidoo<RecipeDetails>(env, "recipe", { id, anonymous: true })));
    } catch (error) {
      console.error("Cookidoo recipe", id, error);
    }
  }
  return recipes;
}

export type Generated = { planned: number; wanted: number; cost: number; cookidoo: boolean };

/** Has Claude put a different dish in place of one planned meal, whoever planned it. */
export async function swapMeal(env: GenerateEnv, mealId: string): Promise<{ meal: PlannedMeal; cost: number }> {
  const old = (await listPlan(env.DB)).find((m) => m.id === mealId);
  if (!old) throw new UserError("That meal is no longer in the plan.");
  const input = generateInput.parse({ from: old.date, to: old.date, meals: [old.meal] });
  const { cost } = await generatePlan(env, input, old);
  const meal = (await listPlan(env.DB, old.date, old.date)).find((m) => m.meal === old.meal)!;
  return { meal, cost };
}

/** With "replacing", only that meal's place is filled, and with some other dish. */
export async function generatePlan(
  env: GenerateEnv,
  input: z.output<typeof generateInput>,
  replacing?: PlannedMeal,
): Promise<Generated> {
  const { from, to, meals, wishes, note, days } = input;
  const [nearby, allSaved, preferences, disliked, stock, kitchen, someday, people] = await Promise.all([
    // A single meal is also kept different from the days after it.
    listPlan(env.DB, addDays(from, -14), addDays(to, replacing ? 6 : 0)),
    listRecipes(env.DB),
    getPreferences(env.DB),
    listDislikes(env.DB),
    listStock(env.DB),
    getKitchen(env.DB),
    listSomeday(env.DB),
    listPeople(env.DB),
  ]);
  const thermomix = hasThermomix(kitchen);
  // Without a Thermomix, a saved Cookidoo recipe cannot be followed.
  const other = (name: string) => name.toLowerCase() !== replacing?.title.toLowerCase();
  const saved = allSaved.filter((r) => liked(r, disliked) && other(r.name) && (thermomix || !isCookidoo(r.url)));
  const season = inSeason(from);
  const named = (kind: Dislike["kind"]) =>
    disliked
      .filter((d) => d.kind === kind)
      .map((d) => (d.note ? `${d.name} (${d.note})` : d.name))
      .join("; ") || "none";
  const taken = new Set(nearby.map((m) => `${m.date} ${m.meal}`));
  const slots: { date: string; meal: (typeof MEALS)[number] }[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    for (const meal of MEALS) {
      if (!meals.includes(meal) || !fitsDay(meal, day) || (!replacing && taken.has(`${day} ${meal}`)) || (meal === "Dinner" && days[day] === "out")) continue;
      slots.push({ date: day, meal });
    }
  }
  if (!slots.length) throw new UserError("Those meals are all planned already. Remove one to have it planned again.");

  const household = [
    `Kitchen equipment:\n${describeKitchen(kitchen)}`,
    `Preferences:\n${preferences.preferences || "none given"}`,
    `To use up or cook soon:\n${preferences.toUse || "nothing"}`,
    // Soonest to expire come first. The list is cut so that it stays cheap.
    `In their fridge, freezer and cupboards (use what expires soon first; old entries may be gone):\n${describeStock(stock.slice(0, 120)) || "not recorded"}`,
    describePeople(people),
    `Everyone eats the same dishes. Choose them so that one serving suits the daily budget of whoever eats 1 serving. ` +
      `Breakfast is not planned: leave about a quarter of the daily targets for it. ` +
      `If lunch or dinner is not among the meals to fill, leave room for that too.`,
    ...(slots.some((s) => WEEKEND_MEALS.includes(s.meal))
      ? [
          "Baking and Dessert are weekend extras. Baking is something to bake, such as bread, muffins or a cake. Dessert is a pudding. " +
            "For both, kcal and protein are for one portion: keep that day's other meals light enough for it.",
        ]
      : []),
    `Foods they did not like, never to be served: ${named("ingredient")}\nDishes they did not like: ${named("recipe")}`,
    `In season in the UK, to favour where it suits: ${[...season.vegetables, ...season.fruit].join(", ")}`,
    `Saved recipes they want to try one day (work in one or two where they fit): ${
      saved.filter((r) => someday.includes(r.id)).map((r) => r.name).join("; ") || "none"
    }`,
    `What they want this week: ${[...wishes, note].filter(Boolean).join("; ") || "nothing special"}`,
    `Particular days:\n${
      Object.entries(days)
        .filter(([day]) => day >= from && day <= to)
        .map(([day, kind]) => `${day} (${weekday(day)}): ${DAY_KINDS[kind]}`)
        .join("\n") || "none"
    }`,
    `To fill:\n${slots.map((s) => `${s.date} (${weekday(s.date)}) ${s.meal}`).join("\n")}`,
    replacing ? `They do not want ${replacing.title} for this meal: choose a clearly different dish.` : "",
    `Already planned around these dates:\n${nearby.filter((m) => m.id !== replacing?.id).map((m) => `${m.date} ${m.meal}: ${m.title}`).join("\n") || "nothing"}`,
    `Their saved recipes:\n${
      saved.map((r) => `- ${r.name} (${r.kcal ?? "?"} kcal, ${r.protein ?? "?"} g, ${r.minutes ?? "?"} min)`).join("\n") || "none"
    }`,
  ].filter(Boolean).join("\n\n");

  // Cookidoo is only searched when there is a Thermomix to cook its recipes with.
  let found: Found[] = [];
  let searchCost = 0;
  if (thermomix) {
    const first = await askClaude(env, {
      system: system(kitchen),
      prompt: `${household}\n\nChoose what to search Cookidoo for, to find recipes that fit what they want, for the meals that suit the Thermomix.`,
      schema: searchPlan,
      maxTokens: 4000,
      effort: "low",
    });
    searchCost = first.cost;
    // One meal needs fewer searches than a week.
    const searches = first.answer.searches.slice(0, replacing ? 3 : SEARCHES);
    found = (await findRecipes(env, searches)).filter((r) => liked(r, disliked) && other(r.name.slice(0, 80)));
  }
  const recipes = thermomix
    ? `\n\nRecipes found on Cookidoo (ingredients are for all the servings):\n${JSON.stringify(
        found.map(({ url: _, active_minutes: __, difficulty: ___, ...r }) => r),
      )}`
    : "";
  const second = await askClaude(env, {
    system: system(kitchen),
    prompt: `${household}${recipes}\n\nPlan every meal listed under "To fill", once each. Use "own" for a dish with no recipe above: something simple such as a sandwich or leftovers${
      kitchen.equipment.length ? ", or a dish for their other equipment, with its method" : ""
    }.`,
    schema: weekPlan,
    // Room for a week of dishes with their steps written out. One dish needs less set aside from the month's limit.
    maxTokens: replacing ? 8000 : 24_000,
    effort: "medium",
  });

  // A dish of Claude's own is checked against the dislikes too.
  const welcome = second.answer.meals.filter(
    (m) => m.from !== "own" || (other(m.title) && liked({ name: m.title, ingredients: m.ingredients }, disliked)),
  );
  const planned = await save(env.DB, welcome, slots, saved, found, allSaved, Boolean(replacing));
  // cookidoo is false only when it was wanted and did not answer.
  return { planned, wanted: slots.length, cost: searchCost + second.cost, cookidoo: !thermomix || found.length > 0 };
}

/** Saves what Claude chose, leaving out anything that is not one of the meals asked for or a real recipe. */
async function save(
  db: D1Database,
  chosen: z.output<typeof weekPlan>["meals"],
  slots: { date: string; meal: string }[],
  saved: Recipe[],
  found: Found[],
  allSaved: Recipe[],
  replaceMine: boolean,
): Promise<number> {
  const open = new Set(slots.map((s) => `${s.date} ${s.meal}`));
  const byName = new Map(saved.map((r) => [r.name.toLowerCase(), r]));
  const taken = new Set(allSaved.map((r) => r.name.toLowerCase()));
  const fresh = new Map<string, z.output<typeof recipeInput>>();
  const whole = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)));
  const entries: { meal: Record<string, unknown>; recipeName?: string }[] = [];
  for (const m of chosen) {
    if (!open.delete(`${m.date} ${m.meal}`)) continue;
    let recipeName: string | undefined;
    let title = m.title;
    if (m.from === "saved") {
      recipeName = byName.get(m.recipe.toLowerCase())?.name;
      if (!recipeName) continue;
      title = recipeName;
    } else if (m.from === "cookidoo") {
      const source = found.find((r) => r.id === m.recipe);
      if (!source) continue;
      recipeName = title = source.name.slice(0, 80);
      if (!byName.has(recipeName.toLowerCase())) {
        const result = recipeInput.safeParse({
          id: crypto.randomUUID(),
          name: recipeName,
          url: source.url,
          servings: source.servings ?? null,
          minutes: source.minutes || null,
          kcal: source.kcal ?? whole(m.kcal, 10_000),
          protein: source.protein ?? whole(m.protein, 1000),
          ingredients: source.ingredients.slice(0, 3000),
        });
        if (!result.success) continue;
        fresh.set(recipeName.toLowerCase(), result.data);
      }
    } else if (m.method.trim()) {
      // A dish with a method is kept as a recipe, so that it can be followed when cooking.
      const name = title.slice(0, 80);
      const key = name.toLowerCase();
      if (byName.has(key) || fresh.has(key)) recipeName = name;
      else if (!taken.has(key)) {
        // The amounts Claude gives for its own dish are for one, except a bake or dessert made in several portions.
        const result = recipeInput.safeParse({
          id: crypto.randomUUID(),
          name,
          servings: WEEKEND_MEALS.includes(m.meal) && m.servings ? Math.min(50, Math.max(1, whole(m.servings, 50))) : 1,
          minutes: m.minutes ? Math.max(1, whole(m.minutes, 1440)) : null,
          kcal: whole(m.kcal, 10_000),
          protein: whole(m.protein, 1000),
          ingredients: m.ingredients.slice(0, 3000),
          method: m.method.slice(0, 3000),
        });
        if (result.success) {
          recipeName = name;
          fresh.set(key, result.data);
        }
      }
    }
    // A recipe's own figures are used where it has them.
    const known = recipeName ? (byName.get(recipeName.toLowerCase()) ?? fresh.get(recipeName.toLowerCase())) : undefined;
    entries.push({
      recipeName,
      meal: {
        id: crypto.randomUUID(),
        date: m.date,
        meal: m.meal,
        title: title.slice(0, 80),
        kcal: known?.kcal == null ? whole(m.kcal, 10_000) : null,
        protein: known?.protein == null ? whole(m.protein, 1000) : null,
        ingredients: recipeName ? "" : m.ingredients.slice(0, 3000),
        note: m.note.slice(0, 500),
      },
    });
  }

  // One statement for all the new recipes: a free Worker may only make so many queries.
  if (fresh.size) {
    const columns = ["id", "name", "url", "servings", "minutes", "kcal", "protein", "ingredients", "method"];
    await db
      .prepare(
        `INSERT INTO recipes (${columns.join(", ")}, source)
         SELECT ${columns.map((c) => `value ->> '${c}'`).join(", ")}, 'claude' FROM json_each(?) WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(JSON.stringify([...fresh.values()]))
      .run();
  }
  const ids = new Map((await listRecipes(db)).map((r) => [r.name.toLowerCase(), r.id]));
  const planned = entries.flatMap(({ meal, recipeName }) => {
    const result = plannedInput.safeParse({ ...meal, recipeId: ids.get(recipeName?.toLowerCase() ?? "") ?? null });
    return result.success ? [result.data] : [];
  });
  if (!planned.length) throw new UserError("Claude did not return any meals that could be saved. Please try again.");
  const kept = await planMeals(db, planned, replaceMine);
  return planned.length - kept.length;
}
