// The week's plan, one planned meal, and saved recipes.
import {
  $, api, attempt, currentTab, el, formatDate, localToday, onConfirmedClick, readNumber, say, show, span,
} from "./common.js";
import { badges } from "./dish.js";
import { keepRecipe, openRecipes } from "./recipes.js";
import { openPlanButton } from "./generate.js";
import { openSwap } from "./swap.js";
import { isCookidoo, photo } from "./photos.js";
import { amount, scaleLine } from "./scale.js";

const MAIN_MEALS = ["Lunch", "Dinner"];
// Offered at weekends only.
const WEEKEND_MEALS = ["Baking", "Dessert"];
const MEAL_ORDER = [...MAIN_MEALS, "Snack", ...WEEKEND_MEALS];

let data = { meals: [], recipes: [], preferences: {}, dislikes: [], someday: [], people: [] };
let weekStart = null; // the Monday shown, or null for this week
let meal = null; // the planned meal on screen, or null when adding
let mealId; // stays the same until a save succeeds, so a retry cannot duplicate it
let recipe = null; // the recipe on screen, or null when adding
let recipeId;
let disliking = null; // the dish being disliked: its name and ingredient lines, and the screen to go back to

const whole = (number) => Math.round(number).toLocaleString("en-GB");

const toDate = (text) => new Date(`${text}T12:00:00Z`);
const addDays = (text, days) => new Date(toDate(text).getTime() + days * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (text) => addDays(text, -((toDate(text).getUTCDay() + 6) % 7));

const figures = ({ kcal, protein }) =>
  [kcal !== null && `${whole(kcal)} kcal`, protein !== null && `${whole(protein)} g protein`].filter(Boolean).join(", ");

const dislikedDish = (title) => data.dislikes.some((d) => d.kind === "recipe" && d.name.toLowerCase() === title.toLowerCase());
const savedRecipe = (id) => data.recipes.find((r) => r.id === id);
const currentStart = () => weekStart ?? mondayOf(localToday());
const isWeekend = (date) => [0, 6].includes(toDate(date).getUTCDay());
const day = (date, options) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

/** A day's planned calories and protein. Meals without figures make it a part total. */
function dayTotal(meals) {
  const totals = ["kcal", "protein"].map((key) => {
    const known = meals.filter((m) => m[key] !== null);
    return known.length ? known.reduce((sum, m) => sum + m[key], 0) : null;
  });
  return figures({ kcal: totals[0], protein: totals[1] });
}

const portions = () => data.people.reduce((sum, p) => sum + p.portion, 0) || 1;

/** What each person's planned meals add up to, beside their budget. Empty when cooking for one. */
function eachTotal(meals) {
  const known = meals.filter((m) => m.kcal !== null);
  if (data.people.length < 2 || !known.length) return "";
  const serving = known.reduce((sum, m) => sum + m.kcal, 0);
  return data.people
    .map((p) => `${p.name} ${whole(serving * p.portion)}${p.kcal === null ? "" : ` of ${whole(p.kcal)}`} kcal`)
    .join(" · ");
}

/** A card: a photo, a small label, a name, and a line of details. */
function tile(recipe, label, main, detail, onclick, facts = recipe) {
  return el(
    "button",
    { type: "button", className: "tile", onclick },
    photo(recipe),
    el("span", { className: "text" }, label && span("label", label), span("main", main), detail && span("detail", detail), facts && badges(facts)),
  );
}

function mealTile(m) {
  const saved = savedRecipe(m.recipeId);
  const facts = { ...(saved ?? { ingredients: m.ingredients }), kcal: m.kcal, protein: m.protein };
  const card = tile(saved, m.meal, m.title, [figures(m), m.note].filter(Boolean).join(" · "), () => openMeal(m), facts);
  // A long press on a phone, or a right click.
  card.oncontextmenu = (event) => {
    event.preventDefault();
    openSwap(m, {
      reload: async () => {
        await load();
        renderWeek();
      },
      change: () => openMeal(m, {}, true),
    });
  };
  return card;
}

/** One day: its meals, then a button for each slot still empty. */
function daySection(date, meals) {
  const taken = new Set(meals.map((m) => m.meal));
  const empty = MEAL_ORDER.filter((kind) => {
    if (taken.has(kind)) return false;
    if (WEEKEND_MEALS.includes(kind)) return isWeekend(date);
    return MAIN_MEALS.includes(kind) || meals.length;
  });
  const name = date === localToday() ? "Today" : day(date, { weekday: "long" });
  return el(
    "section",
    { className: date === localToday() ? "day today" : "day", id: `day-${date}` },
    el(
      "h2",
      { className: "day-title" },
      `${name} ${day(date, { day: "numeric" })}`,
      span("side", data.people.length < 2 ? dayTotal(meals) : ""),
    ),
    eachTotal(meals) && el("p", { className: "hint" }, eachTotal(meals)),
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
  $("week-this").setAttribute("aria-pressed", String(start === thisWeek));
  $("week-next").setAttribute("aria-pressed", String(start === addDays(thisWeek, 7)));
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
  $("swap-hint").hidden = !data.meals.length;
  const reload = async () => {
    await load();
    renderWeek();
  };
  openPlanButton(start, addDays(start, 6), reload, data.people);
  renderDislikes();
  $("people").querySelector(".side").textContent =
    data.people.length === 1 && data.people[0].kcal === null
      ? "1 person"
      : data.people.map((p) => `${p.name}${p.kcal === null ? "" : ` ${whole(p.kcal)}`}`).join(", ");
}

/** The form for who is eating. Filled from what is saved, not while it is being typed in. */
function drawPeople(people) {
  const count = people.length;
  const chips = [...new Set([1, 2, 3, 4, 5, 6, count])].sort((a, b) => a - b);
  $("people-count").replaceChildren(
    ...chips.map((n) =>
      el(
        "button",
        {
          type: "button",
          "aria-pressed": String(n === count),
          onclick: () => {
            const typedSoFar = readPeople();
            drawPeople(Array.from({ length: n }, (_, i) => typedSoFar[i] ?? data.people[i] ?? {}));
            say("people-message", "Tap Save to keep the change.");
          },
        },
        n === 1 ? "1 person" : String(n),
      ),
    ),
  );
  $("people-list").replaceChildren(
    ...people.map((p, i) => {
      const field = (key, label, value, props) => {
        const id = `person-${key}-${i}`;
        const input = el("input", { id, autocomplete: "off", value: value ?? "", ...props });
        input.dataset.key = key;
        return el("div", {}, el("label", { htmlFor: id }, label), input);
      };
      // The names given by default stay blank in the form.
      const given = p.name === (i ? `Person ${i + 1}` : "You") ? "" : p.name;
      return el(
        "fieldset",
        {},
        el("legend", {}, i ? `Person ${i + 1}` : "You"),
        field("name", "Name (optional)", given, { maxLength: 30 }),
        el(
          "div",
          { className: "fields" },
          field("kcal", "Calories a day", p.kcal, { inputMode: "numeric" }),
          field("protein", "Protein a day, g", p.protein, { inputMode: "decimal" }),
        ),
      );
    }),
  );
}

/** What is in the form. A number that cannot be read is NaN. */
const readPeople = () =>
  [...$("people-list").children].map((row) => {
    const value = (key) => row.querySelector(`[data-key="${key}"]`).value.trim();
    const number = (key) => (value(key) ? readNumber(value(key)) : null);
    return { name: value("name"), kcal: number("kcal"), protein: number("protein") };
  });

$("people-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const people = readPeople();
  if (people.some((p) => Number.isNaN(p.kcal) || Number.isNaN(p.protein))) {
    return say("people-message", "Enter calories and protein as numbers.", true);
  }
  $("people-save").disabled = true;
  await attempt("people-message", async () => {
    await api("PUT", "/people", { people });
    await load();
    renderWeek();
    drawPeople(data.people);
    say("people-message", "Saved.");
  });
  $("people-save").disabled = false;
});

async function load() {
  const start = currentStart();
  data = await api("GET", `/meals?from=${start}&to=${addDays(start, 6)}`);
}

export async function openWeek(message = "") {
  await load();
  renderWeek();
  drawPeople(data.people);
  say("people-message", "");
  $("preferences-likes").value = data.preferences.preferences;
  $("preferences-use").value = data.preferences.toUse;
  say("preferences-message", "");
  say("week-message", typeof message === "string" ? message : "");
  show("week");
}

const back = () =>
  currentTab() === "recipes" ? attempt("recipes-message", openRecipes) : attempt("week-message", () => openWeek());

async function changeWeek(days, to) {
  const previous = weekStart;
  weekStart = to ?? addDays(currentStart(), days);
  const worked = await attempt("week-message", async () => {
    await load();
    renderWeek();
    say("week-message", "");
  });
  if (!worked) weekStart = previous;
}

/** Facts such as the calories and the time, each in its own box. */
function facts(...items) {
  const shown = items.filter(([value]) => value !== null && value !== undefined);
  return shown.length
    ? el("ul", { className: "facts" }, ...shown.map(([value, name]) => el("li", {}, el("strong", {}, String(value)), name)))
    : null;
}

const recipeFacts = ({ kcal, protein }, saved) =>
  facts(
    [kcal === null ? null : whole(kcal), "kcal"],
    [protein === null ? null : `${whole(protein)} g`, "protein"],
    [saved?.minutes ?? null, "minutes"],
    [saved?.servings ?? null, "servings"],
  );

/**
 * Ingredient amounts for the number of servings being cooked, starting with everyone eating.
 * "made" is how many servings the amounts as written are for, or null when that is not known.
 */
function ingredientList(ingredients, made, start = portions()) {
  const title = el("h2");
  const list = el("ul", { className: "ingredients" });
  let cooking = made ? start : null;
  const fewer = el("button", { type: "button", "aria-label": "Fewer servings", onclick: () => step(-0.5) }, "−");
  const more = el("button", { type: "button", "aria-label": "More servings", onclick: () => step(0.5) }, "+");
  const count = el("span", { role: "status" });
  const note = el("p", { className: "hint" });
  function step(by) {
    cooking = Math.max(0.5, cooking + by);
    draw();
  }
  function draw() {
    const factor = made ? cooking / made : 1;
    title.textContent = made ? "Ingredients" : "Ingredients as written";
    list.replaceChildren(...ingredients.map((line) => el("li", {}, scaleLine(line, factor))));
    if (!made) return;
    count.textContent = `For ${amount(cooking)} serving${cooking > 1 ? "s" : ""}`;
    fewer.disabled = cooking <= 0.5;
    note.textContent =
      factor === 1 ? "" : `Written for ${made}. Amounts at the start of a line are scaled; the method is as written.`;
  }
  draw();
  return [title, made && el("div", { className: "stepper" }, fewer, count, more), made && note, list].filter(Boolean);
}

/** A recipe's link, ingredients and method. "made" is the servings its ingredients are for. */
function cooking(saved, ingredientsText, made = saved?.servings ?? null, start) {
  const ingredients = (ingredientsText ?? "").split("\n").filter((line) => line.trim());
  return [
    saved?.url &&
      el(
        "a",
        { className: "primary", href: saved.url, target: "_blank", rel: "noopener noreferrer" },
        isCookidoo(saved) ? "Open in Cookidoo" : "Open the recipe",
      ),
    ...(ingredients.length ? ingredientList(ingredients, made, start) : []),
    saved?.method && el("h2", {}, "Method"),
    saved?.method && el("p", { className: "advice" }, saved.method),
  ].filter(Boolean);
}

/** What each person has of a planned meal. */
function servings({ kcal, protein }) {
  if (data.people.length < 2) return null;
  return el(
    "ul",
    { className: "rows people-eat" },
    ...data.people.map((p) =>
      el(
        "li",
        {},
        span("main", `${p.name}: ${amount(p.portion)} serving${p.portion > 1 ? "s" : ""}`),
        span("side", figures({ kcal: kcal && kcal * p.portion, protein: protein && protein * p.portion })),
      ),
    ),
  );
}

function renderCooking() {
  const saved = savedRecipe(meal?.recipeId);
  $("meal-cook").replaceChildren(
    ...(meal
      ? [
          saved && photo(saved, "large"),
          el("p", { className: "when" }, `${meal.meal}, ${formatDate(meal.date)}`),
          recipeFacts(meal, saved && { minutes: saved.minutes }),
          meal.note && el("p", {}, meal.note),
          servings(meal),
          // Claude's amounts for a dish with no recipe are for one serving.
          ...cooking(
            saved,
            saved?.ingredients || meal.ingredients,
            saved?.ingredients ? saved.servings : meal.source === "claude" ? 1 : null,
            // A bake is made whole, however many are eating.
            meal.meal === "Baking" ? (saved?.servings ?? undefined) : undefined,
          ),
        ].filter(Boolean)
      : []),
  );
}

/** The chosen recipe supplies the dish's name and figures, so those fields show them as the default. */
function followRecipe() {
  const chosen = data.recipes.find((r) => r.id === $("meal-recipe").value);
  $("meal-own").hidden = Boolean(chosen);
  $("meal-kcal").placeholder = chosen?.kcal ?? "";
  $("meal-protein").placeholder = chosen?.protein ?? "";
}

/** Baking and dessert can only be chosen for a Saturday or Sunday. */
function followDate() {
  const weekend = isWeekend($("meal-date").value || localToday());
  for (const option of $("meal-kind").options) {
    if (WEEKEND_MEALS.includes(option.value)) option.disabled = option.hidden = !weekend;
  }
  if ($("meal-kind").selectedOptions[0]?.disabled !== false) $("meal-kind").value = "Dinner";
}

/**
 * Shows a planned meal, or the form for a new one, filled in with what is already known. With "changing", the
 * planned meal keeps its day and time, and the dish is left blank for another one.
 */
function openMeal(planned, preset = {}, changing = false) {
  meal = planned;
  mealId = planned?.id ?? crypto.randomUUID();
  const today = localToday();
  const start = currentStart();
  const dish = changing ? null : planned;
  $("meal-title").textContent = changing ? `Change ${planned.meal.toLowerCase()}` : (planned?.title ?? "Add a meal");
  $("meal-recipe").replaceChildren(
    el("option", { value: "" }, "None"),
    ...data.recipes.map((r) => el("option", { value: r.id }, r.name)),
  );
  $("meal-date").value = planned?.date ?? preset.date ?? (start <= today && today <= addDays(start, 6) ? today : start);
  $("meal-kind").value = planned?.meal ?? preset.meal ?? "Dinner";
  $("meal-recipe").value = dish?.recipeId ?? preset.recipeId ?? "";
  $("meal-name").value = dish?.title ?? savedRecipe(preset.recipeId)?.name ?? "";
  $("meal-kcal").value = dish?.ownKcal ?? "";
  $("meal-protein").value = dish?.ownProtein ?? "";
  $("meal-ingredients").value = dish?.ingredients ?? "";
  $("meal-note").value = dish?.note ?? "";
  followDate();
  followRecipe();
  renderCooking();
  if (changing) $("meal-cook").replaceChildren(el("p", { className: "hint" }, `In place of ${planned.title}. Pick a saved recipe or type a dish.`));
  // A new or changing meal is all form; a planned one is mainly for reading.
  $("meal-edit").open = !dish;
  $("meal-edit").querySelector("summary").hidden = !dish;
  $("meal-delete").hidden = !planned;
  $("meal-dislike").hidden = !dish;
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

$("meal-date").addEventListener("change", followDate);
$("meal-recipe").addEventListener("change", () => {
  const chosen = data.recipes.find((r) => r.id === $("meal-recipe").value);
  if (chosen) $("meal-name").value = chosen.name;
  followRecipe();
});

onConfirmedClick($("meal-delete"), () => "Tap again to remove", () =>
  changeMeal(() => api("DELETE", `/meals/${meal.id}`), "Removed from the plan."),
);

/** Reads a dish from the Recipes tab. It may not be saved yet. */
export async function openIdea(dish) {
  await load();
  openRecipe(dish.id ? (savedRecipe(dish.id) ?? dish) : dish);
}

/** Opens a new meal for today with the dish chosen, saving it as a recipe first if need be. */
export async function planIdea(dish) {
  await load();
  let id = data.recipes.find((r) => r.name.toLowerCase() === dish.name.toLowerCase())?.id;
  if (!id) {
    id = await keepRecipe(dish);
    await load();
  }
  openMeal(null, { recipeId: id, date: localToday() });
}

function openRecipe(saved) {
  recipe = saved;
  $("recipe-title").textContent = saved.name;
  $("recipe-view").replaceChildren(
    ...[photo(saved, "large"), badges(saved), recipeFacts(saved, saved), ...cooking(saved, saved.ingredients)].filter(Boolean),
  );
  // A dish that is not saved yet can be planned or kept, but not changed.
  $("recipe-change").hidden = !saved.id;
  $("recipe-dislike").hidden = !saved.id;
  drawOneDay();
  say("recipe-view-message", "");
  show("recipe");
}

function drawOneDay() {
  $("recipe-oneday").textContent = data.someday.includes(recipe.id) ? "♥ On your one day list · remove" : "♡ Save for one day";
}

async function toggleOneDay() {
  $("recipe-oneday").disabled = true;
  await attempt("recipe-view-message", async () => {
    if (data.someday.includes(recipe.id)) {
      await api("DELETE", `/someday/${recipe.id}`);
      await load();
      drawOneDay();
    } else {
      const id = recipe.id ?? (await keepRecipe(recipe));
      await api("PUT", `/someday/${id}`);
      await load();
      openRecipe(savedRecipe(id));
    }
  });
  $("recipe-oneday").disabled = false;
}

const leaveRecipe = () => attempt("recipes-message", openRecipes);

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

$("week-before").addEventListener("click", () => changeWeek(-7));
$("week-after").addEventListener("click", () => changeWeek(7));
$("meal-back").addEventListener("click", back);
$("new-recipe").addEventListener("click", () => editRecipe(null));
$("recipe-back").addEventListener("click", leaveRecipe);
$("recipe-oneday").addEventListener("click", toggleOneDay);
$("recipe-edit-back").addEventListener("click", () => (recipe ? openRecipe(recipe) : show("recipes")));
$("recipe-change").addEventListener("click", () => editRecipe(recipe));
$("recipe-plan").addEventListener("click", () =>
  recipe.id ? openMeal(null, { recipeId: recipe.id }) : attempt("recipe-view-message", () => planIdea(recipe)),
);
$("week-this").addEventListener("click", () => changeWeek(0, mondayOf(localToday())));
$("week-next").addEventListener("click", () => changeWeek(0, addDays(mondayOf(localToday()), 7)));
// What was not liked after eating it.

const UNITS =
  "g|kg|ml|l|oz|lb|tsp|tbsp|teaspoons?|tablespoons?|cups?|pinch(?:es)?|handfuls?|bunch(?:es)?|cloves?|cans?|tins?|packs?|slices?|sprigs?|pieces?|cm";

/** "300 g leeks, sliced" is leeks. A guess, so the screen also takes typed names. */
function foodName(line) {
  return line
    .replace(/\(.*?\)/g, "")
    .split(",")[0]
    .replace(/^[-•*\s]*(?:[\d½¼¾⅓⅔.\/–-]+\s*(?:x\s*)?)*/i, "")
    .replace(new RegExp(`^(?:(?:small|medium|large|heaped|level)\\s+)?(?:(?:${UNITS})\\b\\.?\\s*)*(?:of\\s+)?`, "i"), "")
    .replace(/^(?:(?:bulbs?|fresh|dried|ground)\s+(?:of\s+)?)+|\s+bulbs?$/gi, "")
    .trim()
    .slice(0, 80);
}

function openDislike(dish, ingredientsText, from) {
  disliking = { dish: dish.slice(0, 80), from };
  $("dislike-form").reset();
  $("dislike-dish").checked = dislikedDish(disliking.dish);
  $("dislike-dish").nextElementSibling.textContent = `Don't suggest ${disliking.dish} again`;
  const foods = [...new Set((ingredientsText ?? "").split("\n").map(foodName).filter(Boolean))];
  $("dislike-foods").hidden = !foods.length;
  $("dislike-foods").querySelector(".chips").replaceChildren(
    ...foods.map((food) => {
      const known = data.dislikes.some((d) => d.kind === "ingredient" && d.name.toLowerCase() === food.toLowerCase());
      return el(
        "button",
        {
          type: "button",
          "aria-pressed": String(known),
          onclick: (event) => {
            const chip = event.currentTarget;
            chip.setAttribute("aria-pressed", String(chip.getAttribute("aria-pressed") !== "true"));
          },
        },
        food,
      );
    }),
  );
  say("dislike-message", "");
  show("dislike");
}

$("dislike-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const note = $("dislike-note").value;
  const { dish, from } = disliking;
  const foods = [
    ...[...$("dislike-foods").querySelectorAll('[aria-pressed="true"]')].map((chip) => chip.textContent),
    ...$("dislike-other").value.split(",").map((food) => food.trim()).filter(Boolean),
  ];
  const dislikes = [
    ...($("dislike-dish").checked ? [{ kind: "recipe", name: dish, note }] : []),
    ...foods.map((name) => ({ kind: "ingredient", name, note, dish })),
  ];
  if (!dislikes.length) return say("dislike-message", "Tick the dish, or choose or type a food.", true);
  $("dislike-save").disabled = true;
  await attempt("dislike-message", async () => {
    await api("POST", "/dislikes", { dislikes });
    await load();
    renderDislikes();
    show(from);
    const done = "Noted. Find it under Didn't like on the Week tab.";
    if (from === "meal") return say("meal-message", done);
    await openRecipes(done);
  });
  $("dislike-save").disabled = false;
});

function renderDislikes() {
  $("dislikes").querySelector(".side").textContent = data.dislikes.length || "";
  $("dislike-list").replaceChildren(
    ...data.dislikes.map(({ kind, name, note, dish }) => {
      const detail = [kind === "recipe" ? "Whole dish" : dish && `In ${dish}`, note].filter(Boolean).join(" · ");
      const remove = el("button", { type: "button", "aria-label": `Remove ${name}` }, "Remove");
      remove.onclick = () =>
        changeDislikes(() => api("DELETE", `/dislikes?${new URLSearchParams({ kind, name })}`), `Removed ${name}.`);
      return el("li", {}, el("span", {}, name, detail && el("div", { className: "detail" }, detail)), remove);
    }),
  );
}

/** A change made from the Week tab's list, which stays open. */
function changeDislikes(action, doneText) {
  return attempt("dislikes-message", async () => {
    await action();
    await load();
    renderDislikes();
    say("dislikes-message", doneText);
  });
}

$("dislike-add").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("dislike-new").value.trim();
  if (!name) return say("dislikes-message", "Type a food first.", true);
  const worked = await changeDislikes(() => api("POST", "/dislikes", { dislikes: [{ kind: "ingredient", name }] }), `Added ${name}.`);
  if (worked) $("dislike-new").value = "";
});

$("meal-dislike").addEventListener("click", () => {
  const saved = savedRecipe(meal.recipeId);
  openDislike(meal.title, saved?.ingredients || meal.ingredients, "meal");
});
$("recipe-dislike").addEventListener("click", () => openDislike(recipe.name, recipe.ingredients, "recipe"));
$("dislike-back").addEventListener("click", () => show(disliking.from));
