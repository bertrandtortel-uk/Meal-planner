// The week's plan, one planned meal, and saved recipes.
import {
  $, api, attempt, el, formatDate, localToday, onConfirmedClick, readNumber, say, show, span,
} from "./common.js";

const ASK =
  "Plan my meals for next week in Meal Planner. Use my goal and targets from Fit Feeder, and Cookidoo recipes where you can.";
const MAIN_MEALS = ["Breakfast", "Lunch", "Dinner"];
const MEAL_ORDER = [...MAIN_MEALS, "Snack"];

let data = { meals: [], recipes: [], preferences: {} };
let weekStart = null; // the Monday shown, or null for this week
let meal = null; // the planned meal on screen, or null when adding
let mealId; // stays the same until a save succeeds, so a retry cannot duplicate it
let recipe = null; // the recipe on screen, or null when adding
let recipeId;
const filters = new Set();

const whole = (number) => Math.round(number).toLocaleString("en-GB");

const toDate = (text) => new Date(`${text}T12:00:00Z`);
const addDays = (text, days) => new Date(toDate(text).getTime() + days * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (text) => addDays(text, -((toDate(text).getUTCDay() + 6) % 7));

const figures = ({ kcal, protein }) =>
  [kcal !== null && `${whole(kcal)} kcal`, protein !== null && `${whole(protein)} g protein`].filter(Boolean).join(", ");

const isCookidoo = (r) => /^https?:\/\/([\w-]+\.)*cookidoo\./i.test(r?.url ?? "");
const savedRecipe = (id) => data.recipes.find((r) => r.id === id);
const currentStart = () => weekStart ?? mondayOf(localToday());
const day = (date, options) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

/** A day's planned calories and protein. Meals without figures make it a part total. */
function dayTotal(meals) {
  const totals = ["kcal", "protein"].map((key) => {
    const known = meals.filter((m) => m[key] !== null);
    return known.length ? known.reduce((sum, m) => sum + m[key], 0) : null;
  });
  return figures({ kcal: totals[0], protein: totals[1] });
}

/** A card: a small label, a name, and a line of details. */
function tile(label, main, detail, onclick) {
  return el(
    "button",
    { type: "button", className: "tile", onclick },
    label && span("label", label),
    span("main", main),
    detail && span("detail", detail),
  );
}

function mealTile(m) {
  const saved = savedRecipe(m.recipeId);
  const detail = [figures(m), saved?.minutes && `${saved.minutes} min`, isCookidoo(saved) && "Cookidoo", m.note];
  return tile(m.meal, m.title, detail.filter(Boolean).join(" · "), () => openMeal(m));
}

/** One day: its meals, then a button for each main meal still empty. */
function daySection(date, meals) {
  const taken = new Set(meals.map((m) => m.meal));
  const empty = MEAL_ORDER.filter((kind) => !taken.has(kind) && (MAIN_MEALS.includes(kind) || meals.length));
  const name = date === localToday() ? "Today" : day(date, { weekday: "long" });
  return el(
    "section",
    { className: "day", id: `day-${date}` },
    el(
      "h2",
      { className: "day-title" },
      `${name} ${day(date, { day: "numeric" })}`,
      span("side", dayTotal(meals)),
    ),
    el("ul", { className: "cards" }, ...meals.map((m) => el("li", {}, mealTile(m)))),
    el(
      "div",
      { className: "slots" },
      ...empty.map((kind) =>
        el(
          "button",
          { type: "button", "aria-label": `Add ${kind.toLowerCase()} on ${formatDate(date)}`, onclick: () => openMeal(null, { date, meal: kind }) },
          `+ ${kind}`,
        ),
      ),
    ),
  );
}

function renderWeek() {
  const today = localToday();
  const start = currentStart();
  const thisWeek = mondayOf(today);
  $("week-title").textContent =
    start === thisWeek ? "This week" : start === addDays(thisWeek, 7) ? "Next week" : `Week of ${formatDate(start)}`;
  const short = { day: "numeric", month: "short" };
  $("week-range").textContent = `${day(start, short)} – ${day(addDays(start, 6), short)}`;
  const days = Map.groupBy(data.meals, (m) => m.date);
  const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(start, i));
  $("week-strip").replaceChildren(
    ...dates.map((date) =>
      el(
        "button",
        {
          type: "button",
          className: [date === today && "today", days.has(date) && "planned"].filter(Boolean).join(" "),
          "aria-label": `${formatDate(date)}${days.has(date) ? ", has meals" : ""}`,
          onclick: () => $(`day-${date}`).scrollIntoView({ behavior: "smooth" }),
        },
        day(date, { weekday: "narrow" }),
        el("strong", {}, day(date, { day: "numeric" })),
        el("i"),
      ),
    ),
  );
  $("meal-days").replaceChildren(...dates.map((date) => daySection(date, days.get(date) ?? [])));
  $("plan-empty").hidden = data.meals.length > 0;
}

async function load() {
  const start = currentStart();
  data = await api("GET", `/meals?from=${start}&to=${addDays(start, 6)}`);
}

export async function openWeek(message = "") {
  await load();
  renderWeek();
  $("preferences-likes").value = data.preferences.preferences;
  $("preferences-use").value = data.preferences.toUse;
  say("preferences-message", "");
  say("week-message", typeof message === "string" ? message : "");
  show("week");
}

const back = () => attempt("week-message", () => openWeek());

async function changeWeek(days) {
  const previous = weekStart;
  weekStart = addDays(currentStart(), days);
  const worked = await attempt("week-message", async () => {
    await load();
    renderWeek();
    say("week-message", "");
  });
  if (!worked) weekStart = previous;
}

/** A recipe's facts, link, ingredients and method. */
function cooking(saved, ingredientsText) {
  const ingredients = (ingredientsText ?? "").split("\n").filter((line) => line.trim());
  return [
    saved?.url &&
      el(
        "a",
        { className: "primary", href: saved.url, target: "_blank", rel: "noopener noreferrer" },
        isCookidoo(saved) ? "Open in Cookidoo" : "Open the recipe",
      ),
    ingredients.length && el("h2", {}, saved?.servings ? `Ingredients for ${saved.servings}` : "Ingredients"),
    ingredients.length && el("ul", { className: "ingredients" }, ...ingredients.map((line) => el("li", {}, line))),
    saved?.method && el("h2", {}, "Method"),
    saved?.method && el("p", { className: "advice" }, saved.method),
  ].filter(Boolean);
}

function renderCooking() {
  const saved = savedRecipe(meal?.recipeId);
  const summary =
    meal && [`${meal.meal}, ${formatDate(meal.date)}`, figures(meal), saved?.minutes && `${saved.minutes} min`]
      .filter(Boolean)
      .join(" · ");
  $("meal-cook").replaceChildren(
    ...[
      meal && el("p", { className: "hint" }, summary),
      meal?.note && el("p", {}, meal.note),
      ...(meal ? cooking(saved, saved?.ingredients || meal.ingredients) : []),
    ].filter(Boolean),
  );
}

/** The chosen recipe supplies the dish's name and figures, so those fields show them as the default. */
function followRecipe() {
  const chosen = data.recipes.find((r) => r.id === $("meal-recipe").value);
  $("meal-own").hidden = Boolean(chosen);
  $("meal-kcal").placeholder = chosen?.kcal ?? "";
  $("meal-protein").placeholder = chosen?.protein ?? "";
}

/** Shows a planned meal, or the form for a new one, filled in with what is already known. */
function openMeal(planned, preset = {}) {
  meal = planned;
  mealId = planned?.id ?? crypto.randomUUID();
  const today = localToday();
  const start = currentStart();
  $("meal-title").textContent = planned?.title ?? "Add a meal";
  $("meal-recipe").replaceChildren(
    el("option", { value: "" }, "None"),
    ...data.recipes.map((r) => el("option", { value: r.id }, r.name)),
  );
  $("meal-date").value = planned?.date ?? preset.date ?? (start <= today && today <= addDays(start, 6) ? today : start);
  $("meal-kind").value = planned?.meal ?? preset.meal ?? "Dinner";
  $("meal-recipe").value = planned?.recipeId ?? preset.recipeId ?? "";
  $("meal-name").value = planned?.title ?? savedRecipe(preset.recipeId)?.name ?? "";
  $("meal-kcal").value = planned?.ownKcal ?? "";
  $("meal-protein").value = planned?.ownProtein ?? "";
  $("meal-ingredients").value = planned?.ingredients ?? "";
  $("meal-note").value = planned?.note ?? "";
  followRecipe();
  renderCooking();
  // A new meal is all form; a planned one is mainly for reading.
  $("meal-edit").open = !planned;
  $("meal-edit").querySelector("summary").hidden = !planned;
  $("meal-delete").hidden = !planned;
  say("meal-message", "");
  show("meal");
}

/** Runs a change with the screen's buttons disabled, then goes back to the week. */
async function changeMeal(action, doneText) {
  const buttons = [$("meal-save"), $("meal-delete")];
  for (const button of buttons) button.disabled = true;
  await attempt("meal-message", async () => {
    await action();
    await openWeek(doneText);
  });
  for (const button of buttons) button.disabled = false;
}

/** The typed number, null when blank, or NaN. */
const typed = (id) => {
  const value = $(id).value.trim();
  return value ? readNumber(value) : null;
};

$("meal-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const chosen = data.recipes.find((r) => r.id === $("meal-recipe").value);
  const entry = {
    date: $("meal-date").value,
    meal: $("meal-kind").value,
    title: $("meal-name").value.trim() || chosen?.name || "",
    recipeId: chosen?.id ?? null,
    kcal: typed("meal-kcal"),
    protein: typed("meal-protein"),
    ingredients: chosen ? "" : $("meal-ingredients").value,
    note: $("meal-note").value,
  };
  if (Number.isNaN(entry.kcal) || Number.isNaN(entry.protein)) {
    return say("meal-message", "Enter calories and protein as numbers.", true);
  }
  changeMeal(async () => {
    await api("PUT", `/meals/${mealId}`, entry);
    // Show the week the meal is now in.
    weekStart = mondayOf(entry.date);
  }, "Saved.");
});

$("meal-recipe").addEventListener("change", () => {
  const chosen = data.recipes.find((r) => r.id === $("meal-recipe").value);
  if (chosen) $("meal-name").value = chosen.name;
  followRecipe();
});

onConfirmedClick($("meal-delete"), () => "Tap again to remove", () =>
  changeMeal(() => api("DELETE", `/meals/${meal.id}`), "Removed from the plan."),
);

const matches = {
  cookidoo: isCookidoo,
  quick: (r) => r.minutes !== null && r.minutes <= 30,
  protein: (r) => r.protein !== null && r.protein >= 30,
};

function renderRecipes(message = "") {
  const wanted = $("recipe-search").value.trim().toLowerCase();
  const found = data.recipes.filter(
    (r) => `${r.name}\n${r.ingredients}`.toLowerCase().includes(wanted) && [...filters].every((f) => matches[f](r)),
  );
  $("recipe-list").replaceChildren(
    ...found.map((r) => {
      const detail = [figures(r), r.minutes && `${r.minutes} min`].filter(Boolean).join(" · ");
      return el("li", {}, tile(isCookidoo(r) && "Cookidoo", r.name, detail, () => openRecipe(r)));
    }),
  );
  const none = data.recipes.length
    ? "No recipe matches."
    : "No recipes yet. Ask Claude to find some, or save one by its name and link.";
  say("recipes-message", message || (found.length ? "" : none));
}

/** The saved recipes as they are now, for screens in other files. */
export const savedRecipes = () => data.recipes;

/** Opens the form for a new meal with a saved recipe already chosen. */
export async function planRecipe(savedId) {
  await load();
  openMeal(null, { recipeId: savedId });
}

export { currentStart as shownWeek };

export async function openRecipes(message = "") {
  await load();
  renderRecipes(typeof message === "string" ? message : "");
  show("recipes");
}

function openRecipe(saved) {
  recipe = saved;
  $("recipe-title").textContent = saved.name;
  const facts = [
    figures(saved) && `${figures(saved)} a serving`,
    saved.minutes && `${saved.minutes} min`,
    saved.servings && `serves ${saved.servings}`,
  ];
  $("recipe-view").replaceChildren(
    el("p", { className: "hint" }, facts.filter(Boolean).join(" · ")),
    ...cooking(saved, saved.ingredients),
  );
  show("recipe");
}

const RECIPE_TEXT = ["name", "url", "ingredients", "method"];
const RECIPE_NUMBERS = ["servings", "minutes", "kcal", "protein"];

function editRecipe(saved) {
  recipe = saved;
  recipeId = saved?.id ?? crypto.randomUUID();
  $("recipe-edit-title").textContent = saved ? "Edit recipe" : "New recipe";
  for (const key of [...RECIPE_TEXT, ...RECIPE_NUMBERS]) $(`recipe-${key}`).value = saved?.[key] ?? "";
  $("recipe-delete").hidden = !saved;
  say("recipe-message", "");
  show("recipe-edit");
}

async function changeRecipe(action, doneText) {
  const buttons = [$("recipe-save"), $("recipe-delete")];
  for (const button of buttons) button.disabled = true;
  await attempt("recipe-message", async () => {
    await action();
    await openRecipes(doneText);
  });
  for (const button of buttons) button.disabled = false;
}

$("recipe-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const entry = {};
  for (const key of RECIPE_TEXT) entry[key] = $(`recipe-${key}`).value;
  for (const key of RECIPE_NUMBERS) {
    entry[key] = typed(`recipe-${key}`);
    if (Number.isNaN(entry[key])) return say("recipe-message", "Enter servings, minutes, calories and protein as numbers.", true);
  }
  changeRecipe(() => api("PUT", `/recipes/${recipeId}`, entry), "Saved.");
});

onConfirmedClick($("recipe-delete"), () => "Tap again to delete", () =>
  changeRecipe(() => api("DELETE", `/recipes/${recipe.id}`), "Recipe deleted."),
);

$("preferences-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("preferences-save").disabled = true;
  await attempt("preferences-message", async () => {
    await api("PUT", "/meal-preferences", {
      preferences: $("preferences-likes").value,
      toUse: $("preferences-use").value,
    });
    say("preferences-message", "Saved.");
  });
  $("preferences-save").disabled = false;
});

$("plan-ask").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(ASK);
    say("week-message", "Copied. Paste it into a chat with Claude.");
  } catch {
    say("week-message", `Ask Claude: “${ASK}”`);
  }
});

$("week-before").addEventListener("click", () => changeWeek(-7));
$("week-after").addEventListener("click", () => changeWeek(7));
$("meal-back").addEventListener("click", back);
$("new-recipe").addEventListener("click", () => editRecipe(null));
$("recipe-back").addEventListener("click", () => renderRecipes() ?? show("recipes"));
$("recipe-edit-back").addEventListener("click", () => (recipe ? openRecipe(recipe) : show("recipes")));
$("recipe-change").addEventListener("click", () => editRecipe(recipe));
$("recipe-plan").addEventListener("click", () => openMeal(null, { recipeId: recipe.id }));
$("recipe-search").addEventListener("input", () => renderRecipes());
for (const button of document.querySelectorAll("#recipe-filters button")) {
  button.addEventListener("click", () => {
    const on = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(on));
    filters[on ? "add" : "delete"](button.dataset.filter);
    renderRecipes();
  });
}
