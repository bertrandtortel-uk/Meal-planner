// The Stock tab's API, with a stand-in for the Claude API.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const PORT = 8795;
const FAKE = "http://localhost:8794";
const ORIGIN = `http://localhost:${PORT}`;
const PASSPHRASE = "test-passphrase-123";
const asked = [];
let worker, fake, dir, cookie, answer;

async function standIn(req, res) {
  let body = "";
  for await (const chunk of req) body += chunk;
  asked.push(JSON.parse(body));
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-6",
      content: [{ type: "text", text: JSON.stringify(answer) }],
      stop_reason: "end_turn",
      usage: { input_tokens: 3000, output_tokens: 500 },
    }),
  );
}

const call = (method, path, body, headers = { cookie }) =>
  fetch(`${ORIGIN}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  });
const stock = async () => (await call("GET", "/stock")).json();

before(async () => {
  fake = createServer(standIn).listen(8794);
  dir = await mkdtemp(join(tmpdir(), "stock-"));
  const vars = { APP_PASSPHRASE: PASSPHRASE, ANTHROPIC_API_KEY: "sk-test", ANTHROPIC_BASE_URL: FAKE };
  worker = spawn(
    "node_modules/.bin/wrangler",
    ["dev", "--port", String(PORT), "--persist-to", dir, ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])],
    { stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      const response = await call("POST", "/login", { passphrase: PASSPHRASE }, {});
      cookie = response.headers.get("set-cookie").split(";")[0];
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("wrangler dev did not start");
});

after(async () => {
  process.kill(-worker.pid);
  fake.close();
  await rm(dir, { recursive: true, force: true });
});

test("stock needs a session", async () => {
  assert.equal((await call("GET", "/stock", undefined, {})).status, 401);
  assert.equal((await call("POST", "/stock/scan", {}, {})).status, 401);
});

test("a scan reads the photos and saves nothing until confirmed", async () => {
  await call("POST", "/stock", { place: "Fridge", name: "Milk", amount: "1 pint", expires: "2026-12-30" });
  await call("POST", "/stock", { place: "Fridge", name: "Ham" });
  answer = {
    items: [
      { name: "semi-skimmed milk", amount: "", expires: "", known: "milk" },
      { name: "Cheddar", amount: "half a block", expires: "soon", known: "" },
    ],
  };
  const scan = await (await call("POST", "/stock/scan", { place: "Fridge", photos: ["aGVsbG8="] })).json();
  assert.deepEqual(scan.items.map((i) => [i.name, i.expires]), [["Milk", null], ["Cheddar", null]]);
  assert.ok(scan.cost > 0);
  const content = asked[0].messages[0].content;
  assert.equal(content[0].source.data, "aGVsbG8=");
  assert.match(content[1].text, /Ham/);
  assert.equal((await stock()).items.length, 2);

  const ham = (await stock()).items.find((i) => i.name === "Ham");
  const takenAt = "2026-12-20T09:00:00.000Z";
  const saved = await call("POST", "/stock/confirm", { place: "Fridge", takenAt, items: scan.items, gone: [ham.id] });
  assert.equal(saved.status, 200);
  const now = await stock();
  assert.equal(now.photos.Fridge, takenAt);
  const milk = now.items.find((i) => i.name === "Milk");
  // What the photo could not show is kept, and an old photo does not make a newer edit look older.
  assert.deepEqual([milk.amount, milk.expires, milk.photoAt], ["1 pint", "2026-12-30", takenAt]);
  assert.ok(milk.updatedAt > takenAt);
  assert.deepEqual(now.items.map((i) => i.name), ["Milk", "Cheddar"]);
});

test("items can be edited and removed, and Claude can keep the list too", async () => {
  const milk = (await stock()).items.find((i) => i.name === "Milk");
  const edit = { place: "Fridge", name: "Milk", amount: "", expires: null };
  assert.equal((await call("PUT", `/stock/${milk.id}`, edit)).status, 200);
  assert.equal((await stock()).items.find((i) => i.name === "Milk").expires, null);
  assert.equal((await call("PUT", `/stock/${milk.id}`, { ...edit, name: "cheddar" })).status, 400);
  await call("DELETE", `/stock/${milk.id}`);

  const { key } = await (await call("POST", "/claude-key")).json();
  const use = async (name, args = {}) => {
    const response = await fetch(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const body = await response.text();
    return JSON.parse(body.startsWith("{") ? body : /^data: (\{.*)$/m.exec(body)[1]).result.content[0].text;
  };
  await use("save_stock", { items: [{ place: "Cupboard", name: "Rice", amount: "1 kg" }] });
  assert.match(await use("get_stock"), /"Rice"/);
  assert.equal(await use("remove_stock", { names: ["rice"] }), "Removed 1 items.");
  assert.deepEqual((await stock()).items.map((i) => i.name), ["Cheddar"]);
});
