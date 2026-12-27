// The Cookidoo tools, run against a stand-in. It checks our side only: the real site is not called.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const PORT = 8796;
const FAKE = "http://localhost:8795";
const PASSPHRASE = "test-passphrase-123";
let key;
const APP = "com.vorwerk.cookidoo://code-grant";
const seen = [];
let worker, fake, dir, challenge, state;

const links = (entries) => ({ _links: Object.fromEntries(Object.entries(entries).map(([k, href]) => [k, { href }])) });

async function cookidoo(req, res) {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url, FAKE);
  const send = (status, value, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(typeof value === "string" ? value : JSON.stringify(value));
  };
  seen.push(`${req.method} ${url.pathname}`);
  // The real site refuses a request with no User-Agent.
  if (!req.headers["user-agent"]) return send(403, {});
  if (url.pathname === "/.well-known/openid-configuration") {
    return send(200, { authorization_endpoint: `${FAKE}/authorize`, token_endpoint: `${FAKE}/token` });
  }
  if (url.pathname === "/shopping/en-GB/recipes/add") return send(200, {});
  if (url.pathname === "/authorize") {
    challenge = url.searchParams.get("code_challenge");
    state = url.searchParams.get("state");
    return send(302, "", { Location: "/form", "Set-Cookie": "sid=abc; Path=/" });
  }
  if (url.pathname === "/form") return send(200, '<input type="hidden" name="requestId" value="req-1">');
  if (url.pathname === "/login-srv/login") {
    assert.equal(req.headers.cookie, "sid=abc");
    const form = new URLSearchParams(body);
    if (form.get("password") !== "right") return send(200, "wrong password");
    return send(302, "", { Location: `${APP}?code=c1&state=${state}` });
  }
  if (url.pathname === "/token") {
    const form = new URLSearchParams(body);
    assert.equal(createHash("sha256").update(form.get("code_verifier")).digest("base64url"), challenge);
    return send(200, { access_token: "token-1", refresh_token: "refresh-1", expires_in: 43200 });
  }
  if (url.pathname.endsWith("/.well-known/home")) {
    const service = url.pathname.slice(1, -"/.well-known/home".length);
    return send(
      200,
      links(
        {
          search: { "search:home": `${FAKE}/search/{lang}{?query}` },
          "recipes/recipe": { "recipe:details": "/recipes/recipe/{lang}/{id}" },
          planning: { "planning:api-my-day-recipes": "/planning/{lang}/api/my-day/{dayKey}/recipes/{recipeId}" },
          shopping: { "pantry:add-additional-items-v2": "/shopping/{lang}/additional-items/add" },
        }[service] ?? {},
      ),
    );
  }
  const open = url.pathname === "/search/en" || url.pathname.startsWith("/recipes/");
  assert.equal(req.headers.authorization, open ? undefined : "Bearer token-1");
  if (url.pathname === "/search/en") {
    const food = url.searchParams.get("query");
    if (food) {
      const hit = { rating: 4.5, numberOfRatings: 10 };
      // Like the real search, nothing is found when a word is unknown.
      const image = "https://assets.tmecosys.com/image/upload/{transformation}/img/found";
      if (food.includes("surprise")) return send(200, { data: [] });
      return send(200, { data: [{ ...hit, id: "r2", title: `${food} jam` }, { ...hit, id: "r1", title: `${food} soup`, image }] });
    }
    assert.equal(url.searchParams.get("ingredients"), "leek,potato");
    return send(200, {
      data: [
        { id: "r1", title: "Leek soup", totalTime: 2100, rating: 4.5 },
        { id: "r2", title: "Slow stew", totalTime: 20000 },
      ],
    });
  }
  if (url.pathname === "/recipes/recipe/en-GB/r1") {
    return send(200, {
      id: "r1",
      title: "Leek soup",
      descriptiveAssets: [{ square: "https://assets.tmecosys.com/image/upload/{transformation}/img/leek" }],
      servingSize: { quantity: { value: 4 } },
      times: [{ type: "totalTime", quantity: { value: 2100 } }],
      recipeIngredientGroups: [
        { recipeIngredients: [{ ingredientNotation: "leeks", quantity: { value: 300 }, unitNotation: "g", preparation: "sliced" }] },
      ],
      nutritionGroups: [
        { recipeNutritions: [{ unitNotation: "portion", nutritions: [{ type: "kcal", number: 210.4 }, { type: "protein", number: 6 }] }] },
      ],
    });
  }
  if (req.method === "DELETE") return send(200, { content: null });
  if (url.pathname === "/shopping/en-GB/additional-items/add") {
    assert.deepEqual(JSON.parse(body), { itemsValue: ["milk"] });
    return send(200, { data: [] });
  }
  send(404, {});
}

const rpc = (method, params) =>
  fetch(`http://localhost:${PORT}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

async function tool(name, args) {
  const response = await rpc("tools/call", { name, arguments: args });
  const body = await response.text();
  const { result } = JSON.parse(body.startsWith("{") ? body : /^data: (\{.*)$/m.exec(body)[1]);
  return { error: result.isError, text: result.content[0].text };
}

async function start(password) {
  worker = spawn(
    "node_modules/.bin/wrangler",
    ["dev", "--port", String(PORT), "--persist-to", dir]
      .concat(["--var", `COOKIDOO_URL:${FAKE}`, "--var", `CIAM_URL:${FAKE}`, "--var", `APP_PASSPHRASE:${PASSPHRASE}`])
      .concat(password ? ["--var", "COOKIDOO_EMAIL:a@b.test", "--var", `COOKIDOO_PASSWORD:${password}`] : []),
    { stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(`http://localhost:${PORT}/api/meals`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("wrangler dev did not start");
}

async function stop() {
  process.kill(-worker.pid);
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`http://localhost:${PORT}/`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    } catch {
      return;
    }
  }
}

before(async () => {
  fake = createServer((req, res) =>
    cookidoo(req, res).catch((error) => {
      console.error(error);
      res.writeHead(500).end();
    }),
  ).listen(8795);
  dir = await mkdtemp(join(tmpdir(), "cookidoo-"));
  await start();
  const api = (path, headers, body) =>
    fetch(`http://localhost:${PORT}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body),
    });
  const cookie = (await api("/login", {}, { passphrase: PASSPHRASE })).headers.get("set-cookie").split(";")[0];
  key = (await (await api("/claude-key", { cookie })).json()).key;
});

const toolNames = async () => {
  const body = await (await rpc("tools/list", {})).text();
  const { result } = JSON.parse(body.startsWith("{") ? body : /^data: (\{.*)$/m.exec(body)[1]);
  return result.tools.map((t) => t.name);
};

after(async () => {
  await stop();
  fake.close();
  await rm(dir, { recursive: true, force: true });
});

test("without a Cookidoo sign-in, only search and reading are offered", async () => {
  const names = await toolNames();
  assert.ok(names.includes("search_cookidoo") && names.includes("get_cookidoo_recipes"));
  assert.ok(names.includes("get_recipes"));
  assert.ok(!names.includes("add_to_cookidoo_shopping_list"));
});

test("search and recipes work without signing in", async () => {
  const found = await tool("search_cookidoo", { ingredients: ["leek", "potato"], max_total_minutes: 60 });
  assert.deepEqual(JSON.parse(found.text), [
    { id: "r1", name: "Leek soup", minutes: 35, rating: 4.5, url: `${FAKE}/recipes/recipe/en-GB/r1` },
  ]);
  const [recipe] = JSON.parse((await tool("get_cookidoo_recipes", { ids: ["r1"] })).text);
  assert.equal(recipe.ingredients, "300 g leeks, sliced");
  assert.deepEqual([recipe.servings, recipe.minutes, recipe.kcal, recipe.protein], [4, 35, 210, 6]);
  assert.ok((await tool("get_cookidoo_recipes", { ids: ["r999"] })).error);
  assert.ok(!seen.includes("POST /login-srv/login"));
});

test("seasonal picks are read once a week, with no jam and no dish twice", async () => {
  const read = async () => JSON.parse((await tool("get_seasonal_picks", { date: "2026-12-30" })).text);
  const first = await read();
  assert.equal(first.week, "2026-12-28");
  assert.ok(first.vegetables.includes("leek") && !first.vegetables.includes("courgette"));
  assert.deepEqual(first.picks.map((p) => [p.name, p.kcal]), [["Leek soup", 210]]);
  const asked = seen.length;
  assert.deepEqual(await read(), first);
  assert.equal(seen.length, asked);

  // A disliked food drops the recipes that use it, whether it was picked before or not.
  await tool("save_dislikes", { dislikes: [{ kind: "ingredient", name: "leeks" }] });
  const after = await read();
  assert.ok(after.picks.every((p) => p.name !== "Leek soup"), JSON.stringify(after.picks));
});

test("a rejected password is not retried", async () => {
  await stop();
  await start("wrong");
  assert.ok((await toolNames()).includes("add_to_cookidoo_shopping_list"));
  const item = { items: ["milk"] };
  assert.match((await tool("add_to_cookidoo_shopping_list", item)).text, /did not accept/);
  assert.match((await tool("add_to_cookidoo_shopping_list", item)).text, /try again in 30 minutes/);
  assert.equal(seen.filter((r) => r === "POST /login-srv/login").length, 1);
});

test("signs in once for the account tools", async () => {
  await stop();
  await start("right");
  assert.ok(!(await tool("remove_from_cookidoo_week", { date: "2026-12-28", id: "r1" })).error);
  assert.ok(seen.includes("DELETE /planning/en-GB/api/my-day/2026-12-28/recipes/r1"));
  assert.ok(!(await tool("add_to_cookidoo_shopping_list", { items: ["milk"] })).error);
  assert.equal(seen.filter((r) => r === "POST /login-srv/login").length, 2);
});

test("recipe photos are looked up once, for Cookidoo links only", async () => {
  const post = (path, headers, body) =>
    fetch(`http://localhost:${PORT}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const cookie = (await post("/login", {}, { passphrase: PASSPHRASE })).headers.get("set-cookie").split(";")[0];
  const link = (id) => `https://cookidoo.co.uk/recipes/recipe/en-GB/${id}`;
  const urls = [link("r1"), link("r404"), "https://example.com/recipes/r1"];
  const expected = { photos: { [link("r1")]: "https://assets.tmecosys.com/image/upload/{transformation}/img/leek" }, pending: [] };
  assert.equal((await post("/photos", {}, { urls })).status, 401);
  assert.deepEqual(await (await post("/photos", { cookie }, { urls })).json(), expected);
  assert.deepEqual(await (await post("/photos", { cookie }, { urls })).json(), expected);
  // Other dishes are asked for by name: the app's own have a photo picked, the rest are searched for.
  const names = ["name:Leek and potato soup", "name:Grandma's pie with surprise", "name:surprise"];
  const searches = () => seen.filter((line) => line === "GET /search/en").length;
  const before = searches();
  const named = await (await post("/photos", { cookie }, { urls: names })).json();
  assert.match(named.photos[names[0]], /^https:\/\/assets\.tmecosys\.com\/image\/upload\/\{transformation\}\/img\/recipe\//);
  assert.equal(named.photos[names[1]], "https://assets.tmecosys.com/image/upload/{transformation}/img/found");
  assert.equal(named.photos[names[2]], undefined);
  // The pie is tried twice, the second time without its "with".
  assert.equal(searches() - before, 3);
  await post("/photos", { cookie }, { urls: names });
  assert.equal(searches() - before, 3);
  // Only so many are looked up at once; the rest are left for the next request.
  const many = await (await post("/photos", { cookie }, { urls: Array.from({ length: 8 }, (_, i) => link(`r${500 + i}`)) })).json();
  assert.deepEqual(many.pending, [link("r506"), link("r507")]);
});
