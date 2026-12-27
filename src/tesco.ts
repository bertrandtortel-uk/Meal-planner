import type { McpServer } from "@modelcontextprotocol/server";
import { Basketeer, BasketeerError } from "basketeer";
import { z } from "zod";

// Public Tesco UK catalogue search only. No sign-in, no account, no basket.
// Basketeer is unofficial and reverse-engineered, so this can stop working if Tesco changes its site.

const MAX_ITEMS = 10;

export type Search = (query: string, limit: number) => Promise<Awaited<ReturnType<Basketeer["search"]>>["results"]>;

export function tescoSearch(): Search {
  // Called through an arrow function: Workers reject `fetch` called with another `this`.
  const client = new Basketeer({ fetchImpl: (input, init) => fetch(input, init) });
  return async (query, limit) => (await client.search(query, { limit })).results;
}

/** Looks up each item in turn (Basketeer waits a second between calls) and stops at the first refusal. */
export async function searchProducts(items: string[], perItem: number, search: Search = tescoSearch()) {
  const found: object[] = [];
  for (const item of items) {
    try {
      const results = await search(item, perItem);
      found.push({
        item,
        products: results.map((p) => ({
          title: p.title,
          price_gbp: p.price.actual,
          unit_price_gbp: p.price.unitPrice,
          unit: p.price.unitOfMeasure,
          offers: p.promotions.length ? p.promotions.map((o) => o.description) : undefined,
          available: p.available,
          url: `https://www.tesco.com/groceries/en-GB/products/${p.sku}`,
        })),
      });
    } catch (error) {
      if (!(error instanceof BasketeerError)) throw error;
      return { found, stopped_at: item, error: `${error.name}: ${error.message}` };
    }
  }
  return { found };
}

export function registerTescoTools(server: McpServer) {
  server.registerTool(
    "search_tesco_products",
    {
      title: "Search Tesco",
      description: `Searches the Tesco UK grocery site for up to ${MAX_ITEMS} shopping-list items and returns matching products with prices, offers and links. It cannot sign in, add to a basket, book a slot or pay: give the user the links to add themselves.`,
      inputSchema: z.object({
        items: z.array(z.string().min(2).max(100)).min(1).max(MAX_ITEMS).describe("One search per item, such as 'semi skimmed milk'"),
        per_item: z.number().int().min(1).max(10).optional().describe("Products per item (default 3)"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ items, per_item }) => {
      const result = await searchProducts(items, per_item ?? 3);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result) }],
        isError: "error" in result && result.found.length === 0,
      };
    },
  );
}
