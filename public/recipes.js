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
let everything = false; // whether all the vegetables are shown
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

function vegetableSection({ name, ideas: found }) {
  return el(
    "section",
    { className: "veg" },
    el(
      "h3",
      {},
      capital(name),
      el("a", { href: `https://www.google.com/search?q=${encodeURIComponent(`${name} recipes`)}`, target: "_blank", rel: "noopener noreferrer" }, "More online"),
    ),
    found.length
      ? el("ul", { className: "swipe" }, ...found.map(([dish, tag]) => card(dish, tag)))
      : el("p", { className: "hint" }, "No recipe here for your equipment. Ask Claude for one."),
  );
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
      ? `${found.length} recipe${found.length === 1 ? "" : "s"}`
      : filters.has("oneday") && !someday.length
        ? "Nothing on your one day list yet. Tap ♡ One day on any recipe."
        : "Nothing matches. Take a filter off, or ask Claude for ideas.";
    return;
  }

  const now = ideas.oneDay.filter((o) => o.score > 0 && !o.planned).slice(0, 4);
  $("oneday-now").hidden = !now.length;
  $("oneday-now").querySelector("ul").replaceChildren(...now.map((o) => card(o.recipe, o.why.join(" · "))));

  const rows = vegetables();
  const first = rows.filter((v) => v.featured || v.ideas.some(([, tag]) => tag === "Cookidoo"));
  $("season-list").replaceChildren(...(everything ? rows : first).map(vegetableSection));
  $("season-all").hidden = first.length === rows.length;
  $("season-all").textContent = everything ? "Show fewer" : `All ${rows.length} vegetables in season`;

  const fruit = cookidooPicks().filter((p) => !rows.some((v) => v.name === p.produce));
  $("season-fruit").hidden = !fruit.length;
  $("season-fruit").querySelector("ul").replaceChildren(...fruit.map((p) => card(p, capital(p.produce))));

  $("saved-list").replaceChildren(...saved.map((r) => card(r, label(r))));
  $("saved-none").hidden = Boolean(saved.length);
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
$("season-all").addEventListener("click", () => {
  everything = !everything;
  render();
});
