import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { Context } from "hono";
import { z } from "zod";
import { CookidooError } from "./cookidoo/env";
import { registerCookidooTools } from "./cookidoo/tools";
import { deleteDislike, dislikeInput, listDislikes, mentions, saveDislikes } from "./dislikes";
import type { AppEnv } from "./index";
import { METHOD_STYLE } from "./generate";
import { getKitchen, kitchenPicks, kitchenRules } from "./kitchen";
import { describePeople, listPeople, peopleInput, savePeople, totalPortions } from "./people";
import {
  getPreferences,
  listPlan,
  listRecipes,
  MEALS,
  mergeRecipe,
  nutrients,
  planMeals,
  plannedInput,
  recipeInput,
} from "./meals";
import { addStock, listPhotoTimes, listStock, PLACES, removeStockByName, stockInput } from "./stock";
import { addSomeday, listSomeday } from "./someday";
import { registerTescoTools } from "./tesco";
import { date, parse, UserError } from "./validate";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const INSTRUCTIONS = [
  "Meal Planner: the user's weekly meal plan, saved recipes and food preferences.",
  "Before planning meals: call get_meal_plan, which gives under people who is being cooked for, each one's daily calorie and protein budget, and how many servings of a dish they eat. If the first person has no budget, read their goal and daily targets with the get_goal tool of their Fit Feeder connector (get_food_log there shows what they have been eating), or ask. When they say how many they are cooking for, or give a budget, save it with save_people.",
  "Everyone eats the same dishes: give kcal and protein for one serving, chosen to suit whoever eats 1 serving.",
  "Breakfast is not planned: plan lunch, dinner and snacks only, and leave about a quarter of the daily targets for breakfast.",
  "Saturdays and Sundays also have a Baking slot (something to bake, such as bread, muffins or a cake) and a Dessert slot. Fill them when planning a weekend, unless they say otherwise; kcal and protein are for one portion, and the day's other meals leave room for it. Save the recipe with the number of portions it makes as servings.",
  "get_meal_plan gives kitchen: the equipment they have and how to choose recipes for it. Follow that over any general preference for Cookidoo: they do not want every dish made in the Thermomix. If no equipment is listed, say they can tick it under Kitchen equipment on the Stock tab.",
  `For Thermomix dishes use Cookidoo recipes: find them with search_cookidoo, read them with get_cookidoo_recipes, then save them with save_recipes (same name, url, servings, minutes, kcal, protein and ingredients, no method). For other equipment, use a recipe page you have found, or write your own with ${METHOD_STYLE}. Never make up a link. Cookidoo access is unofficial, so ask for no more than you need. Only change anything in their Cookidoo account when they ask.`,
  "get_meal_plan lists what they did not like after eating it, under disliked: never plan a disliked recipe or a near copy of it, leave disliked foods out, and use the notes to judge what to suggest instead. When they say they did not like something, save it with save_dislikes.",
  "get_stock lists what is in their fridge, freezer and cupboards, with when each was last seen and any expiry date: use what expires soon first, and treat old entries with caution. When they tell you what they have, or send you photos of it, save it with save_stock; when something is used up, remove_stock.",
  "Favour vegetables and fruit in season in the UK: get_seasonal_picks lists them.",
  "get_meal_plan lists saved_for_one_day: recipes they want to try some time. Work one in when it fits the season, their stock and the time they have. When they want to keep a recipe for one day, save it with save_recipes and one_day true.",
  "A recipe's minutes are the whole time, preparation included.",
  "Keep meal plans and recipes here, not in Fit Feeder. When the user says they ate something, log it with Fit Feeder's add_food.",
].join(" ");

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
/** JSON without the empty fields, to keep Claude's context small. */
const json = (value: unknown) =>
  text(JSON.stringify(value, (_, v) => (v === null || v === "" || v === false ? undefined : v)));

const READ = { readOnlyHint: true, openWorldHint: false };
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

/** Runs a tool, and passes mistakes in its input back to Claude as a readable error. */
async function attempt(action: () => Promise<string>) {
  try {
    return text(await action());
  } catch (error) {
    if (error instanceof UserError || error instanceof CookidooError) return { ...text(error.message), isError: true };
    throw error;
  }
}

function createServer(env: AppEnv["Bindings"]): McpServer {
  const server = new McpServer(
    { name: "meal-planner", title: "Meal Planner", version: "1.0.0" },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "get_meal_plan",
    {
      title: "Get meal plan",
      description:
        "Returns what you need to plan meals: the user's kitchen equipment, their food preferences, the foods and recipes they did not like after eating them, what they want to use or cook soon, the recipes they saved to try one day, the names of their saved recipes, and the meals planned in a date range. kcal and protein are for one serving. A meal with source app was put in by the user. Also who is being cooked for, with each one's daily budget and servings. Use get_recipes for ingredients. Their goal is in Fit Feeder's get_goal.",
      inputSchema: z.object({
        from: date.optional().describe("First date, YYYY-MM-DD"),
        to: date.optional().describe("Last date, YYYY-MM-DD"),
      }),
      annotations: READ,
    },
    async ({ from, to }) => {
      const [{ preferences, toUse }, recipes, meals, dislikes, kitchen, someday, people] = await Promise.all([
        getPreferences(env.DB),
        listRecipes(env.DB),
        listPlan(env.DB, from, to),
        listDislikes(env.DB),
        getKitchen(env.DB),
        listSomeday(env.DB),
        listPeople(env.DB),
      ]);
      const disliked = (kind: string) =>
        dislikes.filter((d) => d.kind === kind).map(({ name, note, dish }) => ({ name, note, eaten_in: dish }));
      return json({
        people: people.map(({ name, kcal, protein, portion }) => ({ name, daily_kcal: kcal, daily_protein: protein, servings_a_meal: portion })),
        servings_a_meal_in_all: totalPortions(people),
        kitchen: kitchen.equipment.length || kitchen.notes
          ? { equipment: kitchen.equipment, notes: kitchen.notes, how_to_choose: kitchenRules(kitchen) }
          : "not recorded",
        preferences,
        disliked: dislikes.length ? { foods: disliked("ingredient"), recipes: disliked("recipe") } : null,
        to_use_or_cook_soon: toUse,
        saved_for_one_day: recipes.filter((r) => someday.includes(r.id)).map((r) => r.name),
        saved_recipes: recipes.map(({ name, kcal, protein, minutes }) => ({ name, kcal, protein, minutes })),
        meals: meals.map(({ date, meal, title, kcal, protein, note, source }) => ({
          date,
          weekday: WEEKDAYS[(new Date(date).getUTCDay() + 6) % 7],
          meal,
          title,
          kcal,
          protein,
          note,
          source,
        })),
      });
    },
  );

  server.registerTool(
    "get_recipes",
    {
      title: "Get recipes",
      description:
        "Returns saved recipes with link, ingredients and method. Give names to get only those. kcal and protein are per serving; ingredients are for all the servings.",
      inputSchema: z.object({ names: z.array(z.string()).max(30).optional() }),
      annotations: READ,
    },
    async ({ names }) => {
      const wanted = names && new Set(names.map((n) => n.toLowerCase()));
      const recipes = (await listRecipes(env.DB)).filter((r) => !wanted || wanted.has(r.name.toLowerCase()));
      return json(recipes.map(({ id: _, ...recipe }) => recipe));
    },
  );

  const recipeFields = recipeInput.shape;
  server.registerTool(
    "save_recipes",
    {
      title: "Save recipes",
      description:
        "Saves recipes to the user's collection, one for each name. A recipe with the same name is updated, but on one the user saved themselves only blank fields are filled in. Give ingredients with amounts, one a line, so they can be shopped for, and your best estimate of kcal and protein per serving. For a recipe from Cookidoo or another site, put its real link in url, one you have opened or found by searching and never made up, list the ingredients and leave method out.",
      inputSchema: z.object({
        recipes: z
          .array(
            z.object({
              name: recipeFields.name,
              url: recipeFields.url,
              servings: recipeFields.servings.describe("How many the ingredients make"),
              minutes: recipeFields.minutes.describe("Total time, preparation included"),
              kcal: recipeFields.kcal.describe("Per serving"),
              protein: recipeFields.protein.describe("Grams per serving"),
              ingredients: recipeFields.ingredients.describe("One a line, with amounts"),
              method: recipeFields.method.describe(`Only for a recipe with no link: ${METHOD_STYLE}`),
              one_day: z.boolean().optional().describe("Put it on their list of things to try one day"),
            }),
          )
          .min(1)
          .max(21),
      }),
      annotations: { ...ADD, destructiveHint: true, idempotentHint: true },
    },
    ({ recipes }) =>
      attempt(async () => {
        const lines: string[] = [];
        for (const recipe of recipes) {
          lines.push(await mergeRecipe(env.DB, parse(recipeInput, { ...recipe, id: crypto.randomUUID() })));
          if (recipe.one_day) {
            const kept = (await listRecipes(env.DB)).find((r) => r.name.toLowerCase() === recipe.name.toLowerCase());
            if (kept) await addSomeday(env.DB, kept.id);
          }
        }
        return lines.join("\n");
      }),
  );

  server.registerTool(
    "set_meal_plan",
    {
      title: "Set meal plan",
      description:
        "Puts meals in the user's plan, on the Week tab: one for each date and meal, replacing what you planned there before. Before planning, read get_meal_plan, and follow their preferences and daily targets. Save the dishes you cook with save_recipes first, and name them in recipe. Meals the user put in are kept unless replace_user_meals is true.",
      inputSchema: z.object({
        meals: z
          .array(
            z.object({
              date: date.describe("YYYY-MM-DD"),
              meal: z.enum(MEALS),
              recipe: z.string().optional().describe("Exact name of a saved recipe"),
              title: z.string().optional().describe("Name of the dish. Needed if there is no recipe"),
              kcal: nutrients.kcal.optional().describe("For one serving. Leave out to use the recipe's"),
              protein: nutrients.protein.optional().describe("Grams for one serving. Leave out to use the recipe's"),
              ingredients: z.string().optional().describe("Only without a recipe: one a line, with amounts for one serving"),
              note: z.string().optional().describe("Such as: cook double, or leftovers from Monday"),
            }),
          )
          .min(1)
          .max(56),
        replace_user_meals: z.boolean().default(false).describe("Only if the user asked you to change meals they put in"),
      }),
      annotations: { ...ADD, destructiveHint: true, idempotentHint: true },
    },
    ({ meals, replace_user_meals }) =>
      attempt(async () => {
        const recipes = new Map((await listRecipes(env.DB)).map((r) => [r.name.toLowerCase(), r]));
        const planned = meals.map(({ recipe: wanted, title, ...meal }) => {
          const recipe = wanted ? recipes.get(wanted.toLowerCase()) : undefined;
          if (wanted && !recipe) throw new UserError(`There is no saved recipe called ${wanted}. Save it with save_recipes.`);
          return parse(plannedInput, {
            ...meal,
            id: crypto.randomUUID(),
            title: title || recipe?.name,
            recipeId: recipe?.id ?? null,
          });
        });
        const dislikes = await listDislikes(env.DB);
        const refused = new Set(dislikes.filter((d) => d.kind === "recipe").map((d) => d.name.toLowerCase()));
        const again = planned.find((m) => refused.has(m.title.toLowerCase()));
        if (again) throw new UserError(`They did not like ${again.title}. Plan something else.`);
        const foods = dislikes.filter((d) => d.kind === "ingredient");
        const byId = new Map([...recipes.values()].map((r) => [r.id, r]));
        const warnings = planned.flatMap((m) => {
          const contents = `${m.title}\n${m.ingredients}\n${byId.get(m.recipeId ?? "")?.ingredients ?? ""}`;
          const found = foods.filter((d) => mentions(contents, d.name)).map((d) => d.name);
          return found.length ? [`${m.title} has ${found.join(", ")}`] : [];
        });
        const kept = await planMeals(env.DB, planned, replace_user_meals);
        let answer = `Planned ${planned.length - kept.length} meals.`;
        if (kept.length) answer += ` Kept the user's own: ${kept.map((m) => `${m.date} ${m.meal}`).join(", ")}.`;
        if (warnings.length) {
          answer += ` Check, they did not like these: ${[...new Set(warnings)].join("; ")}. Swap the dish or say how to leave the food out.`;
        }
        return answer;
      }),
  );

  server.registerTool(
    "save_people",
    {
      title: "Save who is eating",
      description:
        "Sets who is being cooked for, with each one's daily calorie and protein budget. Give everyone, the user first: it replaces the list, so start from the people in get_meal_plan. Only save what they said, or their own targets from Fit Feeder.",
      inputSchema: z.object({
        people: z
          .array(
            z.object({
              name: z.string().optional(),
              kcal: nutrients.kcal.optional().describe("A day"),
              protein: nutrients.protein.optional().describe("Grams a day"),
            }),
          )
          .min(1)
          .max(8),
      }),
      annotations: { ...ADD, destructiveHint: true, idempotentHint: true },
    },
    ({ people }) =>
      attempt(async () => {
        await savePeople(env.DB, parse(peopleInput, people));
        return describePeople(await listPeople(env.DB));
      }),
  );

  server.registerTool(
    "save_dislikes",
    {
      title: "Save dislikes",
      description:
        "Records what the user did not like after eating it, so later plans avoid it: a food (vegetable, fruit, spice or anything else, kind ingredient) or a whole dish (kind recipe, with its exact name). Only save what they said.",
      inputSchema: z.object({
        dislikes: z
          .array(
            z.object({
              kind: dislikeInput.shape.kind,
              name: dislikeInput.shape.name.describe("Such as: fennel, or the dish's name"),
              note: dislikeInput.shape.note.describe("Why, in their words"),
              dish: dislikeInput.shape.dish.describe("For a food: the dish they had it in"),
            }),
          )
          .min(1)
          .max(20),
      }),
      annotations: { ...ADD, idempotentHint: true },
    },
    ({ dislikes }) =>
      attempt(async () => {
        await saveDislikes(env.DB, dislikes.map((d) => parse(dislikeInput, d)));
        return `Saved: ${dislikes.map((d) => d.name).join(", ")}.`;
      }),
  );

  server.registerTool(
    "remove_dislike",
    {
      title: "Remove a dislike",
      description: "Takes a food or dish off the disliked list, only when the user asks to give it another chance.",
      inputSchema: z.object({ kind: dislikeInput.shape.kind, name: dislikeInput.shape.name }),
      annotations: { ...ADD, destructiveHint: true, idempotentHint: true },
    },
    ({ kind, name }) =>
      attempt(async () => {
        await deleteDislike(env.DB, kind, name);
        return `${name} is off the disliked list.`;
      }),
  );

  server.registerTool(
    "get_seasonal_picks",
    {
      title: "Get seasonal picks",
      description:
        "Returns the vegetables and fruit in season in the UK for a week, and the Cookidoo recipes the app recommends for that week. The same picks show on the Recipes tab.",
      inputSchema: z.object({ date: date.describe("Any date in the week, YYYY-MM-DD") }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ date }) =>
      attempt(async () => {
        const { picks, ...season } = await kitchenPicks(env, date);
        return JSON.stringify({ ...season, picks: picks.map(({ ingredients: _, ...pick }) => pick) });
      }),
  );

  server.registerTool(
    "get_stock",
    {
      title: "Get stock",
      description:
        "Returns what is in the user's fridge, freezer and cupboards, soonest to expire first: amount, expiry date if known, when it was last seen (updatedAt), when a photo last showed it (photoAt), and when each place was last photographed.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    async () => {
      const [items, lastPhotos] = await Promise.all([listStock(env.DB), listPhotoTimes(env.DB)]);
      return json({ items: items.map(({ id: _, ...item }) => item), last_photos: lastPhotos });
    },
  );

  server.registerTool(
    "save_stock",
    {
      title: "Save stock",
      description:
        "Records food the user has, from what they say or from photos they send you. One with the same name in the same place is updated, so use the names get_stock gives. Give expires only for a date the user said or that you can read on the pack: never estimate it.",
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              place: z.enum(PLACES),
              name: stockInput.shape.name,
              amount: stockInput.shape.amount.describe("Such as: 2 tins, or half a bag"),
              expires: date.optional().describe("YYYY-MM-DD, only if known"),
            }),
          )
          .min(1)
          .max(100),
      }),
      annotations: { ...ADD, destructiveHint: true, idempotentHint: true },
    },
    ({ items }) =>
      attempt(async () => {
        await addStock(env.DB, items.map((item) => parse(stockInput, item)));
        return `Saved ${items.length} items.`;
      }),
  );

  server.registerTool(
    "remove_stock",
    {
      title: "Remove stock",
      description: "Takes food off the stock list when the user says it is used up, thrown out or not there.",
      inputSchema: z.object({
        names: z.array(z.string()).min(1).max(100),
        place: z.enum(PLACES).optional().describe("Leave out to remove it everywhere"),
      }),
      annotations: { ...ADD, destructiveHint: true, idempotentHint: true },
    },
    ({ names, place }) => attempt(async () => `Removed ${await removeStockByName(env.DB, names, place)} items.`),
  );

  registerTescoTools(server);
  registerCookidooTools(server, env);

  return server;
}

export function handleMcp(c: Context<AppEnv>): Promise<Response> {
  return createMcpHandler(() => createServer(c.env)).fetch(c.req.raw);
}
