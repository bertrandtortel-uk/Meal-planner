import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cookidoo } from "./cookidoo";
import { CookidooError, type Env } from "./env";
import { type Collection, line, recipe, type RecipeDetails, recipeUrl, type ShoppingList, type Week } from "./shapes";

const READ = { readOnlyHint: true, openWorldHint: true };
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true };

const recipeId = z.string().regex(/^r\d+$/, "A Cookidoo recipe id looks like r59322.");
const day = z.iso.date();

/** Runs a tool, and passes failures back to Claude as a readable error. */
async function attempt(action: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await action()) }] };
  } catch (error) {
    if (!(error instanceof CookidooError)) console.error(error);
    const text = error instanceof CookidooError ? error.message : "Something went wrong talking to Cookidoo.";
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

function createServer(env: Env): McpServer {
  const server = new McpServer(
    { name: "cookidoo", title: "Cookidoo", version: "1.0.0" },
    {
      instructions:
        "Cookidoo (Thermomix) recipes. Search and recipe reading need no sign-in; saved lists, My Week and the shopping list use the user's own account. To plan meals, search here, read the recipes with get_recipes, then save them in the Meal Planner connector (save_recipes takes the same name, url, servings, minutes, kcal, protein and ingredients; leave its method empty). Only change the Cookidoo week or shopping list when the user asks. Ask for no more than you need, one search at a time: this is an unofficial connection to their account.",
    },
  );

  server.registerTool(
    "search_recipes",
    {
      title: "Search Cookidoo",
      description:
        "Finds recipes by name or by ingredients, such as what needs using up. Returns ids, names, minutes, rating and links. It cannot exclude ingredients: check them with get_recipes.",
      inputSchema: z.object({
        query: z.string().max(100).optional(),
        ingredients: z.array(z.string().max(50)).max(10).optional().describe("Recipes that use these."),
        max_total_minutes: z.number().int().min(5).max(1440).optional().describe("Drops slower hits from the page."),
        page: z.number().int().min(0).max(50).optional().describe("Starts at 0."),
      }),
      annotations: READ,
    },
    (input) =>
      attempt(async () => {
        const found = await cookidoo<{ data?: Hit[] }>(env, "search", {
          anonymous: true,
          query: {
            query: input.query,
            ingredients: input.ingredients?.join(","),
            languages: env.COOKIDOO_LANGUAGE.split("-")[0],
            limit: "20",
            page: input.page === undefined ? undefined : String(input.page),
          },
        });
        // Cookidoo ignores a time filter, so it is applied here.
        const longest = (input.max_total_minutes ?? Infinity) * 60;
        const hits = (found.data ?? []).filter((h) => (h.totalTime ?? 0) <= longest);
        return hits.map((h) => ({
          id: h.id,
          name: h.title,
          minutes: h.totalTime ? Math.round(h.totalTime / 60) : undefined,
          rating: h.rating,
          url: recipeUrl(env, h.id),
        }));
      }),
  );

  server.registerTool(
    "get_recipes",
    {
      title: "Get Cookidoo recipes",
      description:
        "Ingredients, servings, time and kcal and protein for up to 8 recipes. Cooking steps are not included: the user follows the link to cook.",
      inputSchema: z.object({ ids: z.array(recipeId).min(1).max(8) }),
      annotations: READ,
    },
    ({ ids }) =>
      attempt(async () => {
        const recipes = [];
        // One at a time, to go easy on Cookidoo.
        for (const id of ids) recipes.push(recipe(env, await cookidoo<RecipeDetails>(env, "recipe", { id, anonymous: true })));
        return recipes;
      }),
  );

  server.registerTool(
    "get_saved_recipes",
    {
      title: "Get saved recipes",
      description: "The user's own lists and the collections they have added, with the recipes in each.",
      inputSchema: z.object({ page: z.number().int().min(0).max(50).default(0) }),
      annotations: READ,
    },
    ({ page }) =>
      attempt(async () => {
        const query = { page: String(page) };
        const own = await cookidoo<{ customlists?: Collection[] }>(env, "savedLists", {
          query,
          accept: "application/vnd.vorwerk.organize.custom-list.mobile+json",
        });
        const added = await cookidoo<{ managedlists?: Collection[] }>(env, "collections", {
          query,
          accept: "application/vnd.vorwerk.organize.managed-list.mobile+json",
        });
        const short = (c: Collection) => ({
          list: c.title,
          recipes: (c.chapters ?? []).flatMap((ch) => ch.recipes ?? []).map((r) => ({ id: r.id, name: r.title })),
        });
        return { own_lists: (own.customlists ?? []).map(short), collections: (added.managedlists ?? []).map(short) };
      }),
  );

  server.registerTool(
    "get_week",
    {
      title: "Get Cookidoo week",
      description: "What is planned in Cookidoo's My Week for the week around a date.",
      inputSchema: z.object({ date: day }),
      annotations: READ,
    },
    ({ date }) =>
      attempt(async () => {
        const week = await cookidoo<Week>(env, "week", { day: date });
        return (week.myDays ?? []).map((d) => ({
          date: d.id,
          recipes: (d.recipes ?? []).map((r) => ({ id: r.id, name: r.title })),
          own_recipes: d.customerRecipeIds?.length || undefined,
        }));
      }),
  );

  server.registerTool(
    "add_to_week",
    {
      title: "Add to Cookidoo week",
      description: "Plans recipes on a day in Cookidoo's My Week, so they show on the Thermomix. Only when asked.",
      inputSchema: z.object({ date: day, ids: z.array(recipeId).min(1).max(10) }),
      annotations: ADD,
    },
    ({ date, ids }) =>
      attempt(async () => {
        await cookidoo(env, "addToDay", { method: "PUT", body: { recipeIds: ids, dayKey: date } });
        return { added: ids.length, date };
      }),
  );

  server.registerTool(
    "remove_from_week",
    {
      title: "Remove from Cookidoo week",
      description: "Takes one recipe off a day in My Week. Only when asked.",
      inputSchema: z.object({ date: day, id: recipeId }),
      annotations: REMOVE,
    },
    ({ date, id }) =>
      attempt(async () => {
        await cookidoo(env, "removeFromDay", { method: "DELETE", day: date, id });
        return { removed: id, date };
      }),
  );

  server.registerTool(
    "get_shopping_list",
    {
      title: "Get Cookidoo shopping list",
      description: "The recipes and extra items on Cookidoo's shopping list. have: true means already ticked off.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    () =>
      attempt(async () => {
        const list = await cookidoo<ShoppingList>(env, "shopping");
        return {
          recipes: [...(list.recipes ?? []), ...(list.customerRecipes ?? [])].map((r) => ({
            id: r.id,
            name: r.title,
            ingredients: (r.recipeIngredientGroups ?? []).map((i) => ({ item: line(i), have: i.isOwned || undefined })),
          })),
          extra_items: (list.additionalItems ?? []).map((i) => ({ item: i.name, have: i.isOwned || undefined })),
        };
      }),
  );

  server.registerTool(
    "add_to_shopping_list",
    {
      title: "Add to Cookidoo shopping list",
      description: "Adds the ingredients of recipes, or extra items as free text. Only when asked.",
      inputSchema: z.object({
        ids: z.array(recipeId).max(20).default([]),
        items: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
      }),
      annotations: ADD,
    },
    ({ ids, items }) =>
      attempt(async () => {
        if (!ids.length && !items.length) throw new CookidooError("Give recipe ids or items to add.");
        if (ids.length) await cookidoo(env, "addRecipes", { method: "POST", body: { recipeIDs: ids } });
        if (items.length) await cookidoo(env, "addItems", { method: "POST", body: { itemsValue: items } });
        return { recipes_added: ids.length, items_added: items.length };
      }),
  );

  server.registerTool(
    "remove_from_shopping_list",
    {
      title: "Remove recipes from Cookidoo shopping list",
      description: "Takes recipes' ingredients off the shopping list. Only when asked.",
      inputSchema: z.object({ ids: z.array(recipeId).min(1).max(20) }),
      annotations: REMOVE,
    },
    ({ ids }) =>
      attempt(async () => {
        await cookidoo(env, "removeRecipes", { method: "POST", body: { recipeIDs: ids } });
        return { removed: ids.length };
      }),
  );

  return server;
}

type Hit = { id: string; title?: string; totalTime?: number; rating?: number };

export function handleMcp(request: Request, env: Env): Promise<Response> {
  return createMcpHandler(() => createServer(env)).fetch(request);
}
