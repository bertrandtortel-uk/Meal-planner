// The Shop tab's demo list, filled with real Tesco products from the public search: no sign-in, no basket.
// The list itself is made up. Each line takes the product that costs least for what is needed, offers included.
import type { Search } from "./tesco";

type Product = Awaited<ReturnType<Search>>[number];

type Need = {
  aisle: string;
  need: string;
  why: string;
  query: string;
  /** A product's name has to match this, and must not match `not`. */
  match: RegExp;
  not?: RegExp;
  /** How much the recipes use, to work out how many packs. Neither means one of anything will do. */
  grams?: number;
  count?: number;
};

const TRAY = "Roast asparagus and salmon tray";
const LEEK = "Creamy leek and chicken traybake";
const PASTA = "Courgette and prawn linguine";

export const NEEDS: Need[] = [
  { aisle: "Fruit and veg", need: "Asparagus, 250 g", why: TRAY, query: "asparagus", match: /asparagus/i, not: /soup|tart|quiche|risotto|wrapped|sauce/i, grams: 250 },
  { aisle: "Fruit and veg", need: "New potatoes, 300 g", why: TRAY, query: "new potatoes", match: /potato|jersey royal/i, not: /tinned|canned|salad|in water|buttered|crisps|seed|roast/i, grams: 300 },
  { aisle: "Fruit and veg", need: "Leeks, 3", why: LEEK, query: "leeks", match: /leeks?\b/i, not: /soup|sliced|creamed|mix|sauce|pie|chicken/i, grams: 400 },
  { aisle: "Fruit and veg", need: "Lemons, 2", why: "Two dinners", query: "lemons", match: /lemons?\b/i, not: /juice|curd|drink|cake|sole|grass|squash|water|tart/i, count: 2 },
  { aisle: "Meat and fish", need: "Salmon fillets, 2", why: TRAY, query: "salmon fillets", match: /salmon.*fillet/i, not: /smoked|breaded|sauce|butter|glaze|marinade|chilli|teriyaki|honey|lemon|herb|en croute|\bcat\b|\bdog\b/i, count: 2 },
  { aisle: "Meat and fish", need: "Chicken thighs, 4", why: LEEK, query: "boneless chicken thighs", match: /chicken.*thigh/i, not: /breaded|marinated|cooked|sauce|kebab|southern/i, grams: 450 },
  { aisle: "Meat and fish", need: "Prawns, 200 g", why: PASTA, query: "raw king prawns", match: /prawn/i, not: /cocktail|cracker|breaded|tempura|sauce|curry|toast/i, grams: 180 },
  { aisle: "Chilled", need: "Crème fraîche, 100 g", why: LEEK, query: "creme fraiche", match: /cr[eè]me fra[iî]che/i, not: /sauce|soup/i, grams: 100 },
  { aisle: "Chilled", need: "Feta, 80 g", why: "Courgette and feta frittata", query: "feta", match: /feta/i, not: /salad|quiche|tart|pasta|hummus|olives|vegan|free from/i, grams: 80 },
  { aisle: "Cupboard", need: "Butter beans, 1 can", why: LEEK, query: "butter beans", match: /butter ?beans/i, not: /dried|salad|sauce/i, grams: 400 },
  { aisle: "Cupboard", need: "Linguine, 180 g", why: PASTA, query: "linguine", match: /linguine/i, not: /sauce|meal|prawn|chicken|carbonara/i, grams: 180 },
  { aisle: "At home", need: "Eggs, 6", why: "In your fridge", query: "free range eggs", match: /eggs\b/i, not: /chocolate|noodle|scotch|mayonnaise|cooked|easter/i, count: 6 },
  { aisle: "At home", need: "Olive oil", why: "In your cupboard", query: "olive oil", match: /olive oil/i, not: /spread|spray|mayonnaise|sardine|tuna|crisps|bread|flavour|infused|garlic|chilli|basil|lemon|truffle/i },
];

/** Weight or volume in grams or millilitres, read from the name. */
function packSize(title: string): number | null {
  const found = [...title.matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l|litres?)\b/gi)].at(-1);
  if (!found) return null;
  const unit = found[2]!.toLowerCase();
  return Number(found[1]) * (unit === "kg" || unit.startsWith("l") ? 1000 : unit === "cl" ? 10 : 1);
}

function packCount(title: string): number | null {
  const found = /(\d+)\s*pack\b/i.exec(title) ?? /\b(\d{1,2})\b(?![\d.]*\s*(?:kg|g|ml|cl|l|x|%)\b)/i.exec(title);
  if (found) return Number(found[1]);
  return /loose|each|single/i.test(title) ? 1 : null;
}

const pence = (pounds: number) => Math.round(pounds * 100);

/**
 * The offer running today, and what one pack costs with it. Only a plain Clubcard price is taken off: a
 * multi-buy depends on what else is bought, so it is shown but not counted.
 */
function offerOn(product: Product, today: string) {
  const running = product.promotions.filter(
    (o) => (!o.startDate || o.startDate.slice(0, 10) <= today) && (!o.endDate || o.endDate.slice(0, 10) >= today),
  );
  const full = pence(product.price.actual!);
  for (const { description } of running) {
    const found = /^(?:£(\d+(?:\.\d{2})?)|(\d+)p)\b.*clubcard/i.exec(description ?? "");
    if (!found) continue;
    const pay = found[1] ? pence(Number(found[1])) : Number(found[2]);
    if (pay < full) return { offer: description, pay };
  }
  return { offer: running[0]?.description ?? null, pay: full };
}

/** The products that would do, cheapest first for the amount needed, with offers counted. */
export function bestBuys(need: Need, results: Product[], today: string, limit = 3) {
  return results
    .flatMap((p) => {
      // Marketplace goods come from other sellers, not with a Tesco delivery.
      if (!p.available || p.price.actual === null || p.imageUrl?.includes("/marketplace/")) return [];
      if (!need.match.test(p.title) || need.not?.test(p.title)) return [];
      const have = need.count ? packCount(p.title) : need.grams ? packSize(p.title) : 1;
      if (!have) return [];
      const packs = Math.ceil((need.count ?? need.grams ?? 1) / have);
      if (packs > 4) return [];
      return [{
        title: p.title.trim(),
        image: p.imageUrl,
        price: pence(p.price.actual),
        ...offerOn(p, today),
        packs,
        url: `https://www.tesco.com/groceries/en-GB/products/${p.sku}`,
      }];
    })
    .sort((a, b) => a.pay * a.packs - b.pay * b.packs || a.packs - b.packs)
    .slice(0, limit);
}

/** One line at a time, so that the screen fills as they come and Tesco is not asked for everything at once. */
export async function shopLine(index: number, today: string, search: Search) {
  const need = NEEDS[index]!;
  return bestBuys(need, await search(need.query, 24), today);
}

export const shopList = () => NEEDS.map(({ aisle, need, why }) => ({ aisle, need, why }));
