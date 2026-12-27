// The Plan button, run against stand-ins for the Claude API and Cookidoo. Neither real service is called.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const PORT = 8793;
const FAKE = "http://localhost:8792";
const BASE = `http://localhost:${PORT}/api`;
const PASSPHRASE = "test-passphrase-123";
const asked = [];
let worker, fake, dir, cookie, answers, refuse;

async function standIn(req, res) {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url, FAKE);
  const send = (status, value) => {
    res.writeHead(status, { "Content-Type": "application/json", "x-should-retry": "false" });
    res.end(JSON.stringify(value));
  };
  if (url.pathname === "/v1/messages") {
    asked.push({ auth: req.headers.authorization ?? req.headers["x-api-key"], body: JSON.parse(body) });
    if (refuse) return send(401, { type: "error", error: { type: "authentication_error", message: "bad key" } });
    return send(200, {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-6",
      content: [{ type: "text", text: JSON.stringify(answers.shift()) }],
      stop_reason: "end_turn",
      usage: { input_tokens: 5000, output_tokens: 2000 },
    });
  }
  if (url.pathname.endsWith("/.well-known/home")) {
    const href = url.pathname.startsWith("/search") ? ["search:home", "/search/{lang}"] : ["recipe:details", "/recipes/recipe/{lang}/{id}"];
    return send(200, { _links: { [href[0]]: { href: href[1] } } });
  }
  if (url.pathname === "/search/en") return send(200, { data: [{ id: "r1", title: "Leek soup" }] });
  if (url.pathname === "/recipes/recipe/en-GB/r1") {
    return send(200, {
      id: "r1",
      title: "Leek soup",
      servingSize: { quantity: { value: 4 } },
      recipeIngredientGroups: [{ recipeIngredients: [{ ingredientNotation: "leeks", quantity: { value: 3 } }] }],
      nutritionGroups: [{ recipeNutritions: [{ nutritions: [{ type: "kcal", number: 310 }] }] }],
    });
  }
  send(404, {});
}

const call = (method, path, body) =>
  fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie && { cookie }) },
    body: body && JSON.stringify(body),
  });

async function start(vars) {
  dir = await mkdtemp(join(tmpdir(), "generate-"));
  worker = spawn(
    "node_modules/.bin/wrangler",
    ["dev", "--port", String(PORT), "--persist-to", dir, ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])],
    { stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      cookie = undefined;
      const response = await call("POST", "/login", { passphrase: PASSPHRASE });
      cookie = response.headers.get("set-cookie").split(";")[0];
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("wrangler dev did not start");
}

before(async () => {
  fake = createServer(standIn).listen(8792);
  await start({
    APP_PASSPHRASE: PASSPHRASE,
    ANTHROPIC_API_KEY: "sk-test",
    ANTHROPIC_BASE_URL: FAKE,
    COOKIDOO_URL: FAKE,
    AI_MONTHLY_LIMIT_USD: "1",
  });
});

after(async () => {
  process.kill(-worker.pid);
  fake.close();
  await rm(dir, { recursive: true, force: true });
});

const request = { from: "2026-10-05", to: "2026-10-06", meals: ["Dinner"] };
const meal = (date, extra) => ({
  date,
  meal: "Dinner",
  from: "cookidoo",
  recipe: "r1",
  title: "ignored",
  kcal: 999,
  protein: 25,
  ingredients: "",
  method: "",
  note: "",
  ...extra,
});

test("fills the empty meals from real recipes and counts the cost", async () => {
  await call("PUT", "/meals/11111111-1111-4111-8111-111111111111", { date: "2026-10-05", meal: "Lunch", title: "Mine" });
  await call("PUT", "/people", { people: [{ kcal: 2200, protein: 150 }, { name: "Sam", kcal: 1650 }] });
  answers = [
    { searches: ["leek soup"] },
    // A made-up recipe id and a meal that was not asked for are both left out.
    { meals: [meal("2026-10-05"), meal("2026-10-06", { recipe: "r999" }), meal("2026-10-09")] },
  ];
  const done = await (await call("POST", "/generate", request)).json();
  assert.deepEqual([done.planned, done.wanted, done.cookidoo], [1, 2, true]);
  assert.equal(done.cost.toFixed(2), "0.12");
  assert.match(asked[0].auth, /sk-test$/);
  assert.equal(asked[0].body.fallbacks, "default");
  assert.match(asked[1].body.messages[0].content, /3 leeks/);
  assert.match(asked[1].body.messages[0].content, /You: 2200 kcal, 150 g protein; 1 servings\n- Sam: 1650 kcal; 0\.75 servings/);

  const week = await (await call("GET", "/meals?from=2026-10-05&to=2026-10-06")).json();
  assert.deepEqual(week.meals.map((m) => [m.meal, m.title, m.kcal, m.protein, m.source]), [
    ["Lunch", "Mine", null, null, "app"],
    ["Dinner", "Leek soup", 310, 25, "claude"],
  ]);
  assert.equal(week.recipes[0].url, `${FAKE}/recipes/recipe/en-GB/r1`);
  const status = await (await call("GET", "/generate")).json();
  assert.deepEqual([status.ready, status.spent.toFixed(2)], [true, "0.12"]);
});

test("dislikes and the season reach Claude, and a disliked food is never planned", async () => {
  const added = await call("POST", "/dislikes", { dislikes: [{ kind: "ingredient", name: "leek" }] });
  assert.equal(added.status, 200);
  answers = [{ searches: ["soup"] }, { meals: [meal("2026-10-06"), meal("2026-10-06", { from: "own", recipe: "", title: "Leek toast" })] }];
  const done = await (await call("POST", "/generate", request)).json();
  assert.match(done.error, /did not return any meals/);
  const prompt = asked.at(-1).body.messages[0].content;
  assert.match(prompt, /never to be served: leek/);
  assert.match(prompt, /In season in the UK.*pumpkin/);
  assert.doesNotMatch(prompt, /3 leeks/);
  await call("DELETE", "/dislikes?kind=ingredient&name=leek");
});

test("what is wanted of the week and of single days reaches Claude, and a night out has no dinner", async () => {
  answers = [{ searches: [] }, { meals: [meal("2026-10-06", { from: "own", recipe: "", title: "Toast" })] }];
  const wanted = { ...request, wishes: ["Quick"], note: "friends on Tuesday", days: { "2026-10-05": "out", "2026-10-06": "cook" } };
  const done = await (await call("POST", "/generate", wanted)).json();
  assert.deepEqual([done.planned, done.wanted], [1, 1]);
  const prompt = asked.at(-1).body.messages[0].content;
  assert.match(prompt, /What they want this week: Quick; friends on Tuesday/);
  assert.match(prompt, /2026-10-06 \(Tuesday\): they have time to cook/);
  assert.doesNotMatch(prompt, /2026-10-05 \(Monday\) Dinner/);
  const week = await (await call("GET", "/meals?from=2026-10-06&to=2026-10-06")).json();
  for (const m of week.meals) await call("DELETE", `/meals/${m.id}`);
});

test("the kitchen decides how dishes are chosen, and a dish of Claude's own keeps its method", async () => {
  await call("PUT", "/kitchen", { equipment: ["Oven", "Air fryer"], notes: "small fryer" });
  const before = asked.length;
  const own = { from: "own", recipe: "", title: "Air fryer salmon", ingredients: "1 salmon fillet", method: "Air fry at 180C for 10 minutes." };
  answers = [{ meals: [meal("2026-10-06", own)] }];
  const done = await (await call("POST", "/generate", request)).json();
  assert.deepEqual([done.planned, done.cookidoo], [1, true]);
  // Without a Thermomix there is no Cookidoo search, so only one call.
  assert.equal(asked.length, before + 1);
  assert.match(asked.at(-1).body.system, /no Thermomix/);
  assert.match(asked.at(-1).body.messages[0].content, /Oven, Air fryer\nNotes: small fryer/);
  const week = await (await call("GET", "/meals?from=2026-10-06&to=2026-10-06")).json();
  const saved = week.recipes.find((r) => r.name === "Air fryer salmon");
  assert.deepEqual([saved.method, saved.servings, week.meals[0].recipeId], [own.method, 1, saved.id]);
  const season = await (await call("GET", "/seasonal?date=2026-10-06")).json();
  assert.deepEqual([season.picks, /Thermomix/.test(season.note)], [[], true]);
  await call("DELETE", `/meals/${week.meals[0].id}`);
  await call("DELETE", `/recipes/${saved.id}`);
  await call("PUT", "/kitchen", { equipment: [], notes: "" });
});

test("a held meal is swapped for a different dish, even one the user put in", async () => {
  const id = "22222222-2222-4222-8222-222222222222";
  await call("PUT", `/meals/${id}`, { date: "2026-10-06", meal: "Dinner", title: "Toast" });
  const own = (title) => meal("2026-10-06", { from: "own", recipe: "", title });

  // The same dish again is not a swap, and the meal stays.
  answers = [{ searches: [] }, { meals: [own("toast")] }];
  assert.match((await (await call("POST", `/meals/${id}/swap`)).json()).error, /did not return any meals/);

  answers = [{ searches: [] }, { meals: [own("Omelette")] }];
  const done = await (await call("POST", `/meals/${id}/swap`)).json();
  assert.equal(done.meal.title, "Omelette");
  assert.match(asked.at(-1).body.messages[0].content, /They do not want Toast/);
  assert.equal(asked.at(-1).body.max_tokens, 8000);
  const week = await (await call("GET", "/meals?from=2026-10-06&to=2026-10-06")).json();
  assert.deepEqual(week.meals.map((m) => m.title), ["Omelette"]);
  await call("DELETE", `/meals/${done.meal.id}`);
});

test("a refused key costs nothing, and the monthly limit stops further calls", async () => {
  refuse = true;
  const refused = await (await call("POST", "/generate", request)).json();
  assert.match(refused.error, /refused your key/);
  refuse = false;
  assert.equal((await (await call("GET", "/generate")).json()).spent.toFixed(2), "0.66");

  // Each run costs 12 cents, and the second call of a run sets aside about 32, so some way under $1 it stops.
  let error;
  for (let i = 0; i < 12 && !error; i++) {
    answers = [{ searches: [] }, { meals: [meal("2026-10-06", { from: "own", recipe: "", title: "Toast" })] }];
    const done = await (await call("POST", "/generate", request)).json();
    error = done.error;
    const week = await (await call("GET", "/meals?from=2026-10-06&to=2026-10-06")).json();
    for (const m of week.meals) await call("DELETE", `/meals/${m.id}`);
  }
  assert.match(error, /limit of \$1\.00/);
  assert.ok((await (await call("GET", "/generate")).json()).spent <= 1);
});

test("the button is off without a key", async () => {
  process.kill(-worker.pid);
  await rm(dir, { recursive: true, force: true });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await start({ APP_PASSPHRASE: PASSPHRASE, ANTHROPIC_BASE_URL: FAKE });
  const before = asked.length;
  assert.equal((await (await call("GET", "/generate")).json()).ready, false);
  assert.match((await (await call("POST", "/generate", request)).json()).error, /API key/);
  assert.equal(asked.length, before);
});

test("baking is only asked for at the weekend, and keeps its number of portions", async () => {
  const bake = { from: "own", recipe: "", meal: "Baking", title: "Banana bread", method: "1. Bake.", ingredients: "3 bananas", servings: 8 };
  // A fresh database, with the key back on.
  process.kill(-worker.pid);
  await rm(dir, { recursive: true, force: true });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await start({ APP_PASSPHRASE: PASSPHRASE, ANTHROPIC_API_KEY: "sk-test", ANTHROPIC_BASE_URL: FAKE, COOKIDOO_URL: FAKE });
  // 9 October 2026 is a Friday.
  answers = [{ searches: [] }, { meals: [meal("2026-10-10", bake)] }];
  const done = await (await call("POST", "/generate", { from: "2026-10-09", to: "2026-10-10", meals: ["Baking"] })).json();
  assert.equal(done.wanted, 1, done.error);
  assert.equal(done.planned, 1);
  const week = await (await call("GET", "/meals?from=2026-10-09&to=2026-10-10")).json();
  assert.equal(week.recipes.find((r) => r.name === "Banana bread").servings, 8);
});
