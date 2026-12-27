import assert from "node:assert/strict";
import { test } from "node:test";
import { bestBuys, NEEDS } from "../src/shop.ts";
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

test("the Shop list picks the cheapest for the amount needed, counting today's Clubcard price", () => {
  const product = (title, actual, promotions = [], extra = {}) => ({
    sku: "1", title, imageUrl: "https://digitalcontent.api.tesco.com/x.jpeg", available: true,
    price: { actual }, promotions, ...extra,
  });
  const promo = (description, startDate = "2026-01-01", endDate = "2027-12-31") => ({ description, startDate, endDate });
  const salmon = NEEDS.find((n) => n.query === "salmon fillets");
  const picks = bestBuys(salmon, [
    product("Tesco 2 Salmon Fillets 260G", 4.95),
    product("Mowi 2 Salmon Fillets 230G", 6.75, [promo("£4.85 Clubcard Price")]),
    product("Tesco 4 Salmon Fillets 520G", 5.5, [promo("£4.00 Clubcard Price", "2027-02-01")]),
    product("Smoked Salmon Fillet 2 Pack", 1),
    product("Salmon Fillets 2 Pack", 1, [], { imageUrl: "https://digitalcontent.api.tesco.com/v2/media/marketplace/a.jpeg" }),
    product("Tesco 1 Salmon Fillet 120G", 2, [promo("Any 2 for £3 Clubcard Price")]),
  ], "2026-12-27");
  assert.deepEqual(picks.map((p) => [p.title, p.pay, p.packs]), [
    ["Tesco 1 Salmon Fillet 120G", 200, 2],
    ["Mowi 2 Salmon Fillets 230G", 485, 1],
    ["Tesco 2 Salmon Fillets 260G", 495, 1],
  ]);
  assert.equal(picks[0].offer, "Any 2 for £3 Clubcard Price");
});
