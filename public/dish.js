// What shows at a glance for any dish: what it is cooked with, the whole time, and how healthy it looks.
import { el, span } from "./common.js";
import { isCookidoo } from "./photos.js";

// Words in a method that name a piece of equipment.
const TOOLS = [
  ["Thermomix", /thermomix|varoma/i],
  ["Air fryer", /air[- ]?fry/i],
  ["Slow cooker", /slow cooker/i],
  ["Pressure cooker", /pressure cook/i],
  ["Rice cooker", /rice cooker/i],
  ["Microwave", /microwav/i],
  ["Barbecue", /barbecue|\bbbq\b/i],
  ["Oven", /\boven|\broast|\bbake|\bgrill/i],
  ["Hob", /\bpan\b|saucepan|\bwok\b|\bhob\b|\bfry\b|\bboil|simmer|\bpoach|\bsear\b/i],
  ["Blender", /\bblend/i],
];

export function equipmentOf(dish) {
  if (dish.equipment) return dish.equipment;
  if (isCookidoo(dish)) return ["Thermomix"];
  // "Air fry" is not the hob, and a slow or rice cooker is not a pan.
  const method = (dish.method ?? "").replace(/air[- ]?fry\w*/gi, "airfry");
  const found = TOOLS.filter(([name, words]) => words.test(name === "Air fryer" ? dish.method ?? "" : method));
  return found.map(([name]) => name);
}

const VEG =
  /asparagus|aubergine|beetroot|beans?\b|broccoli|sprout|squash|carrot|cauliflower|celeriac|courgette|cucumber|fennel|kale|leek|parsnip|\bpeas?\b|pumpkin|radish|cabbage|spinach|greens|swede|sweetcorn|tomato|watercress|mushroom|\bpeppers?\b(?! flakes)|rocket|lettuce|lentil|chickpea|apple|berr|rhubarb|plum|\bpears?\b/i;
const RICH =
  /double cream|clotted|mascarpone|butter(?!\s*(nut|bean))|sugar|syrup|chocolate|pastry|bacon|chorizo|salami|\bpork sausage|^(\d+\s+)?sausages|mayonnaise|lard\b|deep[- ]fr/i;

export const HEALTH = { 3: "Very healthy", 2: "Balanced", 1: "Treat" };

/**
 * A rough guide from 1 to 3: vegetables and pulses, protein and moderate calories count for it, rich ingredients
 * and many calories against. Null when there is too little to go on.
 */
export function healthOf({ kcal = null, protein = null, ingredients = "" }) {
  const lines = (ingredients ?? "").split("\n").filter(Boolean);
  if (!lines.length) return null;
  let score = Math.min(2, lines.filter((line) => VEG.test(line)).length);
  score -= Math.min(2, lines.filter((line) => RICH.test(line.trim())).length);
  if (kcal !== null) score += kcal <= 550 ? 1 : kcal > 700 ? -1 : 0;
  if (kcal && protein !== null && (protein * 4) / kcal >= 0.2) score += 1;
  return score >= 3 ? 3 : score >= 1 ? 2 : 1;
}

const icon = (name) => {
  const holder = el("i", { className: "mark", ariaHidden: "true" });
  holder.innerHTML = `<svg class="glyph"><use href="/icons.svg#${name}"></use></svg>`;
  return holder;
};

export const toolIcon = (tool) => icon(`tool-${tool.toLowerCase().replaceAll(" ", "-")}`);

export const duration = (minutes) =>
  minutes < 90 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60}` : ""}`;

/** The row of badges, or null when nothing is known. */
export function badges(dish) {
  const tools = equipmentOf(dish);
  const health = healthOf(dish);
  if (!tools.length && !dish.minutes && !health) return null;
  return el(
    "span",
    { className: "badges" },
    ...tools.map((tool) => el("span", { className: "badge" }, toolIcon(tool), tool)),
    dish.minutes && el("span", { className: "badge" }, icon("clock"), duration(dish.minutes)),
    health &&
      el("span", { className: `badge health h${health}`, title: "A rough guide" }, span("dots", "●".repeat(health) + "○".repeat(3 - health)), HEALTH[health]),
  );
}
