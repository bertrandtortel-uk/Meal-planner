import assert from "node:assert/strict";
import { test } from "node:test";
import { searchProducts } from "../src/tesco.ts";

const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const milk = {
  __typename: "ProductType", tpnc: "123", title: "Milk 2L", isForSale: true,
  sellers: { results: [{ price: { actual: 1.65, unitPrice: 0.83, unitOfMeasure: "litre" }, promotions: [] }] },
};

test("maps Tesco products and stops at the first refusal", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return sent.length === 1 ? reply([{ data: { search: { results: [{ node: milk }] } } }]) : reply("Access Denied", 403);
  });
  const out = await searchProducts(["milk", "eggs", "bread"], 3);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].body[0].variables.query, "milk");
  assert.equal(sent[0].headers.authorization, undefined);
  assert.equal(out.stopped_at, "eggs");
  assert.match(out.error, /RateLimitedError/);
  assert.deepEqual(out.found[0].products[0], {
    title: "Milk 2L", price_gbp: 1.65, unit_price_gbp: 0.83, unit: "litre", offers: undefined,
    available: true, url: "https://www.tesco.com/groceries/en-GB/products/123",
  });
});
