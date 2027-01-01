// The Recipes tab, which the app opens on: what is saved for one day and is a good idea now, recipes for the
// vegetables in season, and everything saved. A search or a filter turns it into one list of what matches.
import { $, api, attempt, el, localToday, say, show, span } from "./common.js";
import { badges, equipmentOf, healthOf, toolIcon } from "./dish.js";
import { openIdea, planIdea } from "./meals.js";
import { isCookidoo, photo } from "./photos.js";

const capital = (text) => text[0].toUpperCase() + text.slice(1);
const mondayOf = (text) => {
  const date = new Date(`${text}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};

let ideas = null; // the last /ideas answer
let saved = []; // saved recipes, the one-day list and the dislikes
let someday = [];
let dislikes = [];
let picks = null; // Cookidoo's picks for a week: { week, list }
const opened = new Set(); // the vegetables and fruit whose recipes are shown, kept when the screen is redrawn
const filters = new Set(); // names of the quick filters that are on
const tools = new Set(); // equipment to filter on: any of them will do

const QUICK_FILTERS = [
  ["oneday", "♡ One day", (r) => keptFor(r)],
  ["quick", "30 min or less", (r) => Boolean(r.minutes) && r.minutes <= 30],
  ["healthy", "Very healthy", (r) => healthOf(r) === 3],
  ["protein", "30 g+ protein", (r) => r.protein !== null && r.protein >= 30],
  ["cookidoo", "Cookidoo", isCookidoo],
];
const TOOL_FILTERS = ["Oven", "Hob", "Air fryer", "Thermomix", "Slow cooker", "Microwave"];

const savedAs = (dish) => saved.find((r) => r.name.toLowerCase() === dish.name.toLowerCase());
const keptFor = (dish) => someday.includes(savedAs(dish)?.id);
const disliked = (dish) => dislikes.some((d) => d.kind === "recipe" && d.name.toLowerCase() === dish.name.toLowerCase());

/** A frame with the photo. Until there is one, a dish that is not from Cookidoo shows its equipment's symbol. */
export function picture(dish) {
  const frame = photo(dish);
  const tool = equipmentOf(dish)[0];
  // Only the plain symbol is swapped: a photo already there stays.
  if (!isCookidoo(dish) && tool) frame.querySelector(":scope > .glyph").replaceWith(toolIcon(tool));
  return frame;
}

/** Saves an idea as a recipe, and returns its id. */
export async function keepRecipe({ name, url, servings, minutes, kcal, protein, ingredients, method = "" }) {
  const id = crypto.randomUUID();
  await api("PUT", `/recipes/${id}`, { name, url, servings, minutes, kcal, protein, ingredients, method });
  return id;
}

/** One dish: tap it to read it, or plan it, or keep it for one day. */
function card(dish, label) {
  const keep = el("button", { type: "button", className: "keep" });
  const draw = () => {
    const on = keptFor(dish);
    keep.textContent = on ? "♥ One day" : "♡ One day";
    keep.setAttribute("aria-pressed", String(on));
  };
  draw();
  keep.onclick = async () => {
    keep.disabled = true;
    await attempt("recipes-message", async () => {
      const known = savedAs(dish);
      if (keptFor(dish)) await api("DELETE", `/someday/${known.id}`);
      else await api("PUT", `/someday/${known?.id ?? (await keepRecipe(dish))}`);
      await load();
      render();
    });
    keep.disabled = false;
  };
  return el(
    "li",
    { className: "idea" },
    el(
      "button",
      { type: "button", className: "open", onclick: () => attempt("recipes-message", () => openIdea(savedAs(dish) ?? dish)) },
      picture(dish),
      el("span", { className: "text" }, label && span("label", label), span("main", dish.name), badges(dish)),
    ),
    el(
      "div",
      { className: "actions" },
      keep,
      el("button", { type: "button", onclick: () => attempt("recipes-message", () => planIdea(savedAs(dish) ?? dish)) }, "+ Plan"),
    ),
  );
}

const label = (r) => (disliked(r) ? "Didn't like" : isCookidoo(r) ? "Cookidoo" : "");

const cookidooPicks = () => (picks && picks.week === ideas.week ? picks.list : []);

/** A picture for each food. Where there is no emoji for one, the nearest. */
const FOOD_ICONS = {
  asparagus: "🌱", aubergine: "🍆", beetroot: "🍠", "broad bean": "🫘", broccoli: "🥦", "Brussels sprout": "🥬",
  "butternut squash": "🎃", carrot: "🥕", cauliflower: "🥦", celeriac: "🥔", courgette: "🥒", cucumber: "🥒",
  fennel: "🌿", "green bean": "🫛", kale: "🥬", leek: "🧅", "new potato": "🥔", parsnip: "🥕", pea: "🫛", pumpkin: "🎃",
  "purple sprouting broccoli": "🥦", radish: "🥗", "red cabbage": "🥬", spinach: "🥬", "spring green": "🥬",
  "spring onion": "🧅", swede: "🥔", sweetcorn: "🌽", tomato: "🍅", watercress: "🌿",
  apple: "🍎", blackberry: "🫐", blackcurrant: "🫐", cherry: "🍒", cranberry: "🍒", gooseberry: "🍈", pear: "🍐",
  plum: "🍑", raspberry: "🍓", rhubarb: "🌿", strawberry: "🍓",
};

const counted = (n) => `${n} recipe${n === 1 ? "" : "s"}`;

/** One food: a row to tap, which shows its recipes. */
function foodSection({ name, ideas: found }) {
  const icon = el("span", { className: "food", "aria-hidden": "true" }, FOOD_ICONS[name] ?? "🥗");
  const section = el(
    "details",
    { className: "produce", open: opened.has(name) },
    el("summary", {}, icon, el("h3", {}, capital(name)), span("count", found.length ? counted(found.length) : "None yet")),
    found.length
      ? el("ul", { className: "swipe" }, ...found.map(([dish, tag]) => card(dish, tag)))
      : el("p", { className: "hint" }, "No recipe here for your equipment. Ask Claude for one."),
    el("a", { className: "more", href: `https://www.google.com/search?q=${encodeURIComponent(`${name} recipes`)}`, target: "_blank", rel: "noopener noreferrer" }, `More ${name} recipes online`),
  );
  section.addEventListener("toggle", () => opened[section.open ? "add" : "delete"](name));
  return section;
}

/** The vegetables in season, each with Cookidoo's pick where there is one and then the others. */
function vegetables() {
  const found = cookidooPicks();
  return ideas.vegetables.map((v) => {
    const theirs = found.filter((p) => p.produce === v.name);
    // Not the same dish twice in a row.
    const names = new Set(theirs.map((p) => p.name.toLowerCase()));
    const others = v.ideas.filter((dish) => !names.has(dish.name.toLowerCase()));
    return { ...v, ideas: [...theirs.map((p) => [p, "Cookidoo"]), ...others.map((dish) => [dish, savedAs(dish) ? "Saved" : ""])] };
  });
}

/** Everything on the screen that matches the search and the filters, each dish once. */
function matching(wanted) {
  const all = [
    ...saved,
    ...cookidooPicks(),
    ...vegetables().flatMap((v) => v.ideas.map(([dish]) => dish)),
  ];
  const seen = new Set();
  return all.filter((r) => {
    const key = r.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return (
      `${r.name}\n${r.ingredients}`.toLowerCase().includes(wanted) &&
      QUICK_FILTERS.every(([id, , test]) => !filters.has(id) || test(r)) &&
      (!tools.size || equipmentOf(r).some((tool) => tools.has(tool)))
    );
  });
}

function render() {
  if (!ideas) return;
  const wanted = $("recipe-search").value.trim().toLowerCase();
  const searching = Boolean(wanted || filters.size || tools.size);
  $("recipes-browse").hidden = searching;
  $("recipes-found").hidden = !searching;
  if (searching) {
    const found = matching(wanted);
    $("found-list").replaceChildren(...found.map((r) => card(r, label(r))));
    $("found-count").textContent = found.length
      ? counted(found.length)
      : filters.has("oneday") && !someday.length
        ? "Nothing on your one day list yet. Tap ♡ One day on any recipe."
        : "Nothing matches. Take a filter off, or ask Claude for ideas.";
    return;
  }

  const now = ideas.oneDay.filter((o) => o.score > 0 && !o.planned).slice(0, 4);
  $("oneday-now").hidden = !now.length;
  $("oneday-now").querySelector("ul").replaceChildren(...now.map((o) => card(o.recipe, o.why.join(" · "))));
  $("oneday-count").textContent = counted(now.length);

  const rows = vegetables();
  $("season-list").replaceChildren(...rows.map(foodSection));
  $("season-count").textContent = `${rows.length} veg`;

  const fruit = cookidooPicks().filter((p) => !rows.some((v) => v.name === p.produce));
  const fruits = [...new Set(fruit.map((p) => p.produce))].map((name) => ({
    name,
    ideas: fruit.filter((p) => p.produce === name).map((p) => [p, "Cookidoo"]),
  }));
  $("season-fruit").hidden = !fruits.length;
  $("fruit-list").replaceChildren(...fruits.map(foodSection));
  $("fruit-count").textContent = `${fruits.length} fruit`;

  $("saved-list").replaceChildren(...saved.map((r) => card(r, label(r))));
  $("saved-none").hidden = Boolean(saved.length);
  $("saved-count").textContent = saved.length ? counted(saved.length) : "";
}

async function load() {
  const today = localToday();
  const [found, meals] = await Promise.all([api("GET", `/ideas?date=${today}`), api("GET", `/meals?from=${today}&to=${today}`)]);
  ideas = found;
  saved = meals.recipes;
  someday = meals.someday;
  dislikes = meals.dislikes;
}

/** Cookidoo is slower, so its picks are added when they come, once a week's worth. */
async function loadPicks() {
  const week = mondayOf(localToday());
  if (picks?.week === week) return;
  say("season-cookidoo", "Looking on Cookidoo too…");
  try {
    const found = await api("GET", `/seasonal?date=${week}`);
    picks = { week, list: found.picks };
    say("season-cookidoo", "");
    render();
  } catch {
    // The app's own recipes are still there. The next visit tries again.
    say("season-cookidoo", "Cookidoo did not answer.");
  }
}

export async function openRecipes(message = "") {
  await load();
  render();
  say("recipes-message", typeof message === "string" ? message : "");
  show("recipes");
  loadPicks();
}

function filterChip(set, id, text) {
  return el(
    "button",
    {
      type: "button",
      "aria-pressed": "false",
      onclick: (event) => {
        const on = !set.has(id);
        set[on ? "add" : "delete"](id);
        event.currentTarget.setAttribute("aria-pressed", String(on));
        render();
      },
    },
    text,
  );
}

$("recipe-filters").replaceChildren(
  ...QUICK_FILTERS.map(([id, text]) => filterChip(filters, id, text)),
  ...TOOL_FILTERS.map((tool) => filterChip(tools, tool, tool)),
);
$("recipe-search").addEventListener("input", render);
