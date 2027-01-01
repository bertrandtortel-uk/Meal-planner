import { type Context, Hono } from "hono";
import { z } from "zod";
import { BasketeerError } from "basketeer";
import { login, logout, requirePassphraseSet, requireSession } from "./auth";
import { aiStatus } from "./ai";
import { createClaudeKey, deleteClaudeKey, getClaudeKey, requireClaudeKey } from "./claude-key";
import { CookidooError, type CookidooEnv } from "./cookidoo/env";
import { deleteDislike, dislikeInput, listDislikes, saveDislikes } from "./dislikes";
import { ideas } from "./ideas";
import { addSomeday, listSomeday, removeSomeday } from "./someday";
import { generateInput, type GenerateEnv, generatePlan, swapMeal } from "./generate";
import { EQUIPMENT_TYPES, getKitchen, kitchenInput, kitchenPicks, saveKitchen } from "./kitchen";
import { handleMcp } from "./mcp";
import { listPeople, peopleInput, savePeople } from "./people";
import { findPhotos, photosInput } from "./photos";
import {
  deletePlanned,
  deleteRecipe,
  getPreferences,
  listPlan,
  listRecipes,
  plannedInput,
  preferencesInput,
  recipeInput,
  savePlanned,
  savePreferences,
  saveRecipe,
} from "./meals";
import { ensureSchema } from "./schema";
import { NEEDS, shopLine, shopList } from "./shop";
import { tescoSearch } from "./tesco";
import {
  addStock,
  confirmInput,
  confirmScan,
  deleteStock,
  editStock,
  listPhotoTimes,
  listStock,
  scanInput,
  scanPhotos,
  stockEdit,
  stockInput,
} from "./stock";
import { date, parse, UserError } from "./validate";

export type AppEnv = { Bindings: GenerateEnv & { ASSETS: Fetcher; APP_PASSPHRASE: string } };

const app = new Hono<AppEnv>();

app.onError((error, c) => {
  if (error instanceof CookidooError) return c.json({ error: error.message }, 502);
  if (error instanceof UserError) return c.json({ error: error.message }, 400);
  console.error(error);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});
app.notFound((c) => c.json({ error: "Not found." }, 404));

app.use(async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
app.use(requirePassphraseSet);
app.use(async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
});

app.all("/mcp", requireClaudeKey, handleMcp);

const api = app.basePath("/api");

api.post("/login", login);
api.post("/logout", logout);

api.use("/claude-key", requireSession);
api.get("/claude-key", async (c) => c.json({ createdAt: await getClaudeKey(c.env.DB) }));
api.post("/claude-key", async (c) => c.json({ key: await createClaudeKey(c.env.DB) }));
api.delete("/claude-key", async (c) => {
  await deleteClaudeKey(c.env.DB);
  return c.json({ ok: true });
});

// The Shop tab: a made-up list, and for each line what Tesco sells today. No Tesco sign-in.
api.use("/shop/*", requireSession);
api.use("/shop", requireSession);
api.get("/shop", (c) => c.json({ items: shopList() }));
api.get("/shop/:line", async (c) => {
  const line = Number(c.req.param("line"));
  if (!NEEDS[line]) return c.notFound();
  try {
    return c.json({ products: await shopLine(line, new Date().toISOString().slice(0, 10), tescoSearch()) });
  } catch (error) {
    if (!(error instanceof BasketeerError)) throw error;
    console.error(error);
    return c.json({ error: "Tesco did not answer. Try again in a minute." }, 502);
  }
});

// Everything the Meals screens need, for the week between the two dates.
api.use("/meals/*", requireSession);
api.get("/meals", async (c) => {
  const [from, to] = ["from", "to"].map((key) => parse(date.optional(), c.req.query(key)));
  const [meals, recipes, preferences, dislikes, someday, people] = await Promise.all([
    listPlan(c.env.DB, from, to),
    listRecipes(c.env.DB),
    getPreferences(c.env.DB),
    listDislikes(c.env.DB),
    listSomeday(c.env.DB),
    listPeople(c.env.DB),
  ]);
  return c.json({ meals, recipes, preferences, dislikes, someday, people });
});
api.put("/meals/:id", async (c) => {
  await savePlanned(c.env.DB, parse(plannedInput, await bodyWithId(c)));
  return c.json({ ok: true });
});
api.post("/meals/:id/swap", async (c) => c.json(await swapMeal(c.env, c.req.param("id"))));
api.delete("/meals/:id", async (c) => {
  await deletePlanned(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});
api.use("/meal-preferences", requireSession);
api.put("/meal-preferences", async (c) => {
  await savePreferences(c.env.DB, parse(preferencesInput, await c.req.json().catch(() => null)));
  return c.json({ ok: true });
});
api.use("/people", requireSession);
api.put("/people", async (c) => {
  const body = parse(z.object({ people: peopleInput }), await c.req.json().catch(() => null));
  await savePeople(c.env.DB, body.people);
  return c.json({ people: await listPeople(c.env.DB) });
});
api.use("/dislikes", requireSession);
api.post("/dislikes", async (c) => {
  const body = parse(z.object({ dislikes: z.array(dislikeInput).min(1).max(40) }), await c.req.json().catch(() => null));
  await saveDislikes(c.env.DB, body.dislikes);
  return c.json({ ok: true });
});
api.delete("/dislikes", async (c) => {
  await deleteDislike(c.env.DB, c.req.query("kind") ?? "", c.req.query("name") ?? "");
  return c.json({ ok: true });
});
api.use("/kitchen", requireSession);
api.get("/kitchen", async (c) => c.json({ ...(await getKitchen(c.env.DB)), choices: EQUIPMENT_TYPES }));
api.put("/kitchen", async (c) => {
  await saveKitchen(c.env.DB, parse(kitchenInput, await c.req.json().catch(() => null)));
  return c.json({ ok: true });
});
api.use("/photos", requireSession);
api.post("/photos", async (c) =>
  c.json(await findPhotos(c.env, parse(photosInput, await c.req.json().catch(() => null)).urls)),
);
api.use("/ideas", requireSession);
api.get("/ideas", async (c) => c.json(await ideas(c.env.DB, parse(date, c.req.query("date")))));
api.use("/someday/*", requireSession);
api.put("/someday/:id", async (c) => {
  await addSomeday(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});
api.delete("/someday/:id", async (c) => {
  await removeSomeday(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});
api.use("/seasonal", requireSession);
api.get("/seasonal", async (c) => c.json(await kitchenPicks(c.env, parse(date, c.req.query("date")))));
api.use("/recipes/*", requireSession);
api.put("/recipes/:id", async (c) => {
  await saveRecipe(c.env.DB, parse(recipeInput, await bodyWithId(c)), "app");
  return c.json({ ok: true });
});
api.delete("/recipes/:id", async (c) => {
  await deleteRecipe(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});

// The fridge, freezer and cupboards. A scan only reads the photos; confirm saves what the user kept.
api.use("/stock/*", requireSession);
api.get("/stock", async (c) => {
  const [items, photos, { ready, spent, limit }] = await Promise.all([listStock(c.env.DB), listPhotoTimes(c.env.DB), aiStatus(c.env)]);
  return c.json({ items, photos, ai: { ready, spent, limit } });
});
api.post("/stock", async (c) => {
  await addStock(c.env.DB, [parse(stockInput, await c.req.json().catch(() => null))]);
  return c.json({ ok: true });
});
api.post("/stock/scan", async (c) => c.json(await scanPhotos(c.env, parse(scanInput, await c.req.json().catch(() => null)))));
api.post("/stock/confirm", async (c) => {
  await confirmScan(c.env.DB, parse(confirmInput, await c.req.json().catch(() => null)));
  return c.json({ ok: true });
});
api.put("/stock/:id", async (c) => {
  await editStock(c.env.DB, parse(stockEdit, await bodyWithId(c)));
  return c.json({ ok: true });
});
api.delete("/stock/:id", async (c) => {
  await deleteStock(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});

// The Plan button, which calls the Claude API.
api.use("/generate", requireSession);
api.get("/generate", async (c) => c.json(await aiStatus(c.env)));
api.post("/generate", async (c) =>
  c.json(await generatePlan(c.env, parse(generateInput, await c.req.json().catch(() => null)))),
);

/** The request body with the id from the address. */
async function bodyWithId(c: Context<AppEnv>): Promise<unknown> {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  return { ...body, id: c.req.param("id") };
}

export default app;
