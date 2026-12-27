// "In season this week" on the Week tab. Nothing is fetched until it is opened.
import { $, api, attempt, el, say, span } from "./common.js";
import { photo } from "./photos.js";
import { planRecipe, savedRecipes, shownWeek } from "./meals.js";

const section = $("seasonal");
let shown = null; // the week on screen
let wanted = null; // the week being fetched

const list = (names) => names.join(", ");

async function plan(pick, button) {
  button.disabled = true;
  await attempt("seasonal-message", async () => {
    const { produce: _, ...recipe } = pick;
    const same = () => savedRecipes().find((r) => r.name.toLowerCase() === recipe.name.toLowerCase());
    let id = same()?.id;
    if (!id) {
      id = crypto.randomUUID();
      await api("PUT", `/recipes/${id}`, recipe);
    }
    await planRecipe(id);
  });
  button.disabled = false;
}

function card(pick) {
  const detail = [
    pick.minutes && `${pick.minutes} min`,
    pick.kcal !== null && `${Math.round(pick.kcal)} kcal`,
    pick.protein !== null && `${Math.round(pick.protein)} g protein`,
  ].filter(Boolean);
  const button = el("button", { type: "button", "aria-label": `Add ${pick.name} to the plan` }, "Add to plan");
  button.onclick = () => plan(pick, button);
  return el(
    "li",
    { className: "pick" },
    photo(pick),
    el("span", { className: "text" }, span("label", pick.produce), span("main", pick.name), span("detail", detail.join(" · "))),
    el(
      "div",
      { className: "actions" },
      el("a", { href: pick.url, target: "_blank", rel: "noopener noreferrer" }, "Open in Cookidoo"),
      button,
    ),
  );
}

async function load() {
  const week = shownWeek();
  if (!section.open || week === shown || week === wanted) return;
  wanted = week;
  $("seasonal-produce").textContent = "";
  $("seasonal-list").replaceChildren();
  say("seasonal-message", "Looking on Cookidoo…");
  const worked = await attempt("seasonal-message", async () => {
    const data = await api("GET", `/seasonal?date=${week}`);
    if (wanted !== week) return; // another week was asked for meanwhile
    $("seasonal-produce").textContent = `Vegetables: ${list(data.vegetables)}. Fruit: ${list(data.fruit)}.`;
    $("seasonal-list").replaceChildren(...data.picks.map(card));
    say("seasonal-message", data.picks.length ? "" : (data.note ?? "No recipes found for this week."));
    shown = week;
  });
  if (!worked || wanted === week) wanted = null;
}

section.addEventListener("toggle", load);
// The week's title is redrawn when another week is shown, and the dislike count when that list changes.
const redrawn = new MutationObserver(() => {
  shown = null;
  load();
});
for (const element of [$("week-range"), $("dislikes").querySelector(".side")]) redrawn.observe(element, { childList: true });
