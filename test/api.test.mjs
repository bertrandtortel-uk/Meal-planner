import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const PORT = 8799;
const ORIGIN = `http://localhost:${PORT}`;
const BASE = `${ORIGIN}/api`;
const PASSPHRASE = "test-passphrase-123";
const ID = "11111111-1111-4111-8111-111111111111";
let server, dir, cookie;

const call = (method, path, body, headers = { cookie }) =>
  fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  });

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "meals-"));
  server = spawn(
    "node_modules/.bin/wrangler",
    ["dev", "--port", String(PORT), "--persist-to", dir, "--var", `APP_PASSPHRASE:${PASSPHRASE}`],
    { stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(`${BASE}/meals`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("wrangler dev did not start");
});

after(async () => {
  process.kill(-server.pid);
  await rm(dir, { recursive: true, force: true });
});

const mcp = (key, method, params = {}) =>
  fetch(`${ORIGIN}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(key && { Authorization: `Bearer ${key}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

/** Sends an MCP request and returns its result, from either a JSON or an event-stream response. */
async function mcpResult(key, method, params) {
  const response = await mcp(key, method, params);
  assert.equal(response.status, 200);
  const body = await response.text();
  const message = JSON.parse(body.startsWith("{") ? body : /^data: (\{.*)$/m.exec(body)[1]);
  assert.ok(message.result, body);
  return message.result;
}

const get = async (path) => (await call("GET", path)).json();
const uuid = () => crypto.randomUUID();

test("data needs a valid session and Claude needs its key", async () => {
  assert.equal((await call("GET", "/meals", undefined, {})).status, 401);
  const forged = { cookie: `session=9999999999.${"0".repeat(64)}` };
  assert.equal((await call("GET", "/meals", undefined, forged)).status, 401);
  assert.equal((await mcp(undefined, "tools/list")).status, 401);
  assert.equal((await mcp(`meal_${"0".repeat(64)}`, "tools/list")).status, 401);
});

test("login rejects a wrong passphrase and accepts the right one", async () => {
  assert.equal((await call("POST", "/login", { passphrase: "wrong" }, {})).status, 401);
  assert.equal((await call("POST", "/login", {}, {})).status, 401);
  const response = await call("POST", "/login", { passphrase: PASSPHRASE }, {});
  assert.equal(response.status, 200);
  const header = response.headers.get("set-cookie");
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  cookie = header.split(";")[0];
});

test("meals are planned by Claude and the user, and recipes are saved", async () => {
  assert.equal((await call("GET", "/meals", undefined, {})).status, 401);
  assert.equal((await call("PUT", `/recipes/${ID}`, { name: "x" }, {})).status, 401);
  assert.equal((await call("PUT", "/meal-preferences", {}, {})).status, 401);
  const { key } = await (await call("POST", "/claude-key")).json();
  const use = (name, args = {}) => mcpResult(key, "tools/call", { name, arguments: args });
  const read = async (name, args) => JSON.parse((await use(name, args)).content[0].text);
  const week = () => get("/meals?from=2026-10-05&to=2026-10-11");

  assert.equal((await week()).preferences.preferences, "Use Cookidoo recipes whenever possible.");
  assert.equal((await call("PUT", "/meal-preferences", { preferences: "No mushrooms", toUse: "Spinach" })).status, 200);
  const mine = uuid();
  assert.equal((await call("PUT", `/recipes/${mine}`, { name: "Miso salmon", url: "javascript:alert(1)" })).status, 400);
  await call("PUT", `/recipes/${mine}`, { name: "Miso salmon", kcal: 500 });

  // On the user's recipe Claude fills blanks only; its own it can revise.
  await use("save_recipes", { recipes: [{ name: "miso salmon", kcal: 900, protein: 40, ingredients: "2 salmon fillets" }] });
  await use("save_recipes", { recipes: [{ name: "Dhal", kcal: 400, protein: 20 }] });
  await use("save_recipes", { recipes: [{ name: "Dhal", kcal: 420 }] });
  const recipes = await read("get_recipes");
  assert.deepEqual(recipes.map((r) => [r.name, r.kcal, r.protein, r.source]), [
    ["Dhal", 420, 20, "claude"],
    ["Miso salmon", 500, 40, "app"],
  ]);

  const dinner = { date: "2026-10-05", meal: "Dinner" };
  assert.equal((await use("set_meal_plan", { meals: [{ ...dinner, recipe: "Nothing" }] })).isError, true);
  assert.equal((await use("set_meal_plan", { meals: [dinner] })).isError, true);
  assert.equal((await use("set_meal_plan", { meals: [{ ...dinner, title: "a" }, { ...dinner, title: "b" }] })).isError, true);
  assert.equal((await week()).meals.length, 0);
  await use("set_meal_plan", { meals: [{ ...dinner, recipe: "Dhal" }, { date: "2026-10-05", meal: "Snack", title: "Porridge", kcal: 300 }] });
  await use("set_meal_plan", { meals: [{ ...dinner, recipe: "Miso salmon" }] });
  let { meals, preferences } = await week();
  assert.equal(preferences.toUse, "Spinach");
  assert.deepEqual(meals.map((m) => [m.meal, m.title, m.kcal, m.protein]), [
    ["Dinner", "Miso salmon", 500, 40],
    ["Snack", "Porridge", 300, null],
  ]);

  // The user's meals are kept unless Claude is told to replace them.
  const lunch = { date: "2026-10-05", meal: "Lunch", title: "Sandwich" };
  assert.equal((await call("PUT", `/meals/${uuid()}`, lunch)).status, 200);
  assert.equal((await call("PUT", `/meals/${uuid()}`, lunch)).status, 400);
  const kept = await use("set_meal_plan", { meals: [{ ...lunch, title: "Soup" }] });
  assert.match(kept.content[0].text, /Kept the user's own/);
  assert.equal((await week()).meals[0].title, "Sandwich");
  await use("set_meal_plan", { meals: [{ ...lunch, title: "Soup" }], replace_user_meals: true });
  assert.equal((await week()).meals[0].title, "Soup");

  await call("DELETE", `/recipes/${mine}`);
  const after = (await read("get_meal_plan", { from: "2026-10-05", to: "2026-10-05" })).meals;
  assert.deepEqual([after[1].title, after[1].weekday, after[1].kcal], ["Miso salmon", "Monday", undefined]);
  for (const meal of (await week()).meals) await call("DELETE", `/meals/${meal.id}`);
  assert.equal((await week()).meals.length, 0);
});


test("baking and dessert are planned at weekends only", async () => {
  const { key } = await (await call("POST", "/claude-key")).json();
  const use = (name, args = {}) => mcpResult(key, "tools/call", { name, arguments: args });
  // 9 October 2026 is a Friday.
  const bake = { date: "2026-10-09", meal: "Baking", title: "Banana bread" };
  assert.equal((await call("PUT", `/meals/${uuid()}`, bake)).status, 400);
  assert.equal((await use("set_meal_plan", { meals: [bake] })).isError, true);
  assert.equal((await call("PUT", `/meals/${uuid()}`, { ...bake, date: "2026-10-10" })).status, 200);
  await use("set_meal_plan", { meals: [{ date: "2026-10-11", meal: "Dessert", title: "Apple crumble" }] });
  const { meals } = await get("/meals?from=2026-10-09&to=2026-10-11");
  assert.deepEqual(meals.map((m) => [m.date, m.meal]), [["2026-10-10", "Baking"], ["2026-10-11", "Dessert"]]);
  for (const meal of meals) await call("DELETE", `/meals/${meal.id}`);
});

test("dislikes are saved by the user and Claude, and plans respect them", async () => {
  assert.equal((await call("POST", "/dislikes", {}, {})).status, 401);
  const { key } = await (await call("POST", "/claude-key")).json();
  const use = (name, args = {}) => mcpResult(key, "tools/call", { name, arguments: args });
  const list = async () => (await get("/meals")).dislikes;

  assert.equal((await call("POST", "/dislikes", { dislikes: [] })).status, 400);
  await call("POST", "/dislikes", { dislikes: [{ kind: "ingredient", name: "Fennel", note: "aniseed", dish: "Soup" }] });
  await use("save_dislikes", { dislikes: [{ kind: "ingredient", name: "fennel" }, { kind: "recipe", name: "Fish pie" }] });
  assert.deepEqual(await list(), [
    { kind: "ingredient", name: "Fennel", note: "aniseed", dish: "Soup" },
    { kind: "recipe", name: "Fish pie", note: "", dish: "" },
  ]);
  const plan = JSON.parse((await use("get_meal_plan")).content[0].text);
  assert.deepEqual(plan.disliked.recipes, [{ name: "Fish pie" }]);

  const dinner = { date: "2026-10-06", meal: "Dinner" };
  assert.equal((await use("set_meal_plan", { meals: [{ ...dinner, title: "fish pie" }] })).isError, true);
  const planned = await use("set_meal_plan", { meals: [{ ...dinner, title: "Salad", ingredients: "2 fennels" }] });
  assert.match(planned.content[0].text, /Salad has Fennel/);

  await use("remove_dislike", { kind: "recipe", name: "fish pie" });
  assert.equal((await call("DELETE", "/dislikes?kind=ingredient&name=fennel")).status, 200);
  assert.deepEqual(await list(), []);
});

test("the kitchen is saved by the app and read by Claude", async () => {
  assert.equal((await call("GET", "/kitchen", undefined, {})).status, 401);
  assert.equal((await call("PUT", "/kitchen", { equipment: ["Toaster oven"] })).status, 400);
  assert.equal((await call("PUT", "/kitchen", { equipment: ["Air fryer", "Oven"], notes: "4 L" })).status, 200);
  assert.equal((await call("PUT", "/kitchen", { equipment: ["Oven"], types: { Oven: "Induction" } })).status, 400);
  const types = { Oven: "Gas", Hob: "Induction" }; // the hob is not ticked, so its type is dropped
  assert.equal((await call("PUT", "/kitchen", { equipment: ["Air fryer", "Oven"], notes: "4 L", types })).status, 200);
  const { choices, ...saved } = await get("/kitchen");
  assert.deepEqual(saved, { equipment: ["Oven", "Air fryer"], notes: "4 L", types: { Oven: "Gas" } });
  assert.ok(choices.Hob.includes("Induction"));
  const { key } = await (await call("POST", "/claude-key")).json();
  const plan = await mcpResult(key, "tools/call", { name: "get_meal_plan", arguments: {} });
  const { kitchen } = JSON.parse(plan.content[0].text);
  assert.deepEqual(kitchen.equipment, ["Oven (Gas)", "Air fryer"]);
  assert.match(kitchen.how_to_choose, /no Thermomix/);
});

test("recipes saved for one day come up when the season or the stock makes it a good idea", async () => {
  const stew = uuid();
  const plain = uuid();
  await call("PUT", `/recipes/${plain}`, { name: "Plain rice", ingredients: "100 g rice" });
  await call("PUT", `/recipes/${stew}`, { name: "Leek and chicken pie", ingredients: "2 leeks\n300 g chicken", minutes: 90 });
  for (const id of [stew, plain]) assert.equal((await call("PUT", `/someday/${id}`)).status, 200);
  assert.equal((await call("PUT", `/someday/${uuid()}`)).status, 400);
  await call("POST", "/stock", { id: uuid(), place: "Fridge", name: "chicken", expires: "2026-12-29" });

  const found = await get("/ideas?date=2026-12-27");
  assert.deepEqual(found.oneDay.map((o) => [o.recipe.name, o.score > 0]), [["Leek and chicken pie", true], ["Plain rice", false]]);
  assert.deepEqual(found.oneDay[0].why, ["Uses your chicken before its date", "Leek in season", "Time for a long cook at the weekend"]);
  const leek = found.vegetables.find((v) => v.name === "leek");
  assert.equal(leek.ideas.length, 2);
  assert.equal(leek.ideas[0].name, "Leek and chicken pie");
  assert.equal(found.vegetables.filter((v) => v.featured).length, 4);

  // Only what the kitchen can cook is offered.
  await call("PUT", "/kitchen", { equipment: ["Air fryer"], notes: "" });
  const fryer = await get("/ideas?date=2026-12-27");
  const own = fryer.vegetables.flatMap((v) => v.ideas).filter((r) => r.equipment);
  assert.ok(own.length && own.every((r) => r.equipment.every((e) => e === "Air fryer")));
  await call("PUT", "/kitchen", { equipment: [], notes: "" });

  await call("DELETE", `/recipes/${stew}`);
  await call("DELETE", `/someday/${plain}`);
  assert.deepEqual((await get("/meals")).someday, []);
  await call("DELETE", `/recipes/${plain}`);
});

test("the people cooked for are saved, each with a budget and a portion", async () => {
  assert.equal((await call("PUT", "/people", { people: [{}] }, {})).status, 401);
  assert.deepEqual((await get("/meals")).people, [{ name: "You", kcal: null, protein: null, portion: 1 }]);
  assert.equal((await call("PUT", "/people", { people: [] })).status, 400);
  assert.equal((await call("PUT", "/people", { people: Array(9).fill({}) })).status, 400);
  assert.equal((await call("PUT", "/people", { people: [{ kcal: -1 }] })).status, 400);
  assert.equal((await call("PUT", "/people", { people: [{ kcal: 2000, protein: 120 }, { name: "Sam", kcal: 2500 }, {}] })).status, 200);
  assert.deepEqual((await get("/meals")).people.map((p) => [p.name, p.kcal, p.portion]), [
    ["You", 2000, 1],
    ["Sam", 2500, 1.25],
    ["Person 3", null, 1],
  ]);

  const { key } = await (await call("POST", "/claude-key")).json();
  const use = (name, args = {}) => mcpResult(key, "tools/call", { name, arguments: args });
  const plan = JSON.parse((await use("get_meal_plan")).content[0].text);
  assert.equal(plan.servings_a_meal_in_all, 3.25);
  assert.equal(plan.people[1].servings_a_meal, 1.25);
  const saved = await use("save_people", { people: [{ name: "Bo", kcal: 1800 }] });
  assert.match(saved.content[0].text, /Cooking for 1\./);
  assert.deepEqual((await get("/meals")).people, [{ name: "Bo", kcal: 1800, protein: null, portion: 1 }]);
});
