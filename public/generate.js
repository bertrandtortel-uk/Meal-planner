// The "Plan with Claude" block on the Week screen, and its status in Settings.
import { $, api, localToday, readNumber, say } from "./common.js";

const ASK =
  "Plan my meals for next week in Meal Planner. Use my goal and targets from Fit Feeder, and suit the recipes to my kitchen equipment.";

let week; // { from, to, reload }, for the week on screen
let busy = false;
let filled = false; // the targets are filled in once, so typing is not overwritten

const money = (dollars) => `$${dollars.toFixed(2)}`;

/** Sets the block up for the week shown. Past days are not planned. */
export async function openPlanButton(start, end, reload) {
  const today = localToday();
  week = { from: start < today ? today : start, to: end, reload };
  $("plan-block").hidden = end < today;
  if (busy) return;
  say("plan-message", "");
  try {
    const status = await api("GET", "/generate");
    $("plan-form").hidden = !status.ready;
    $("plan-ask").hidden = status.ready;
    $("plan-hint").textContent = status.ready
      ? `Fills the empty meals of this week. About 20 cents a time; ${money(status.spent)} of ${money(status.limit)} used this month.`
      : "Ask Claude in a chat to plan the week. To plan from here instead, set up the API key in Settings.";
    if (!filled) {
      $("plan-kcal").value = status.targets.kcal ?? "";
      $("plan-protein").value = status.targets.protein ?? "";
      filled = true;
    }
  } catch (error) {
    say("plan-message", error.message, true);
  }
}

export async function showApiStatus() {
  const { ready, model, spent, limit } = await api("GET", "/generate");
  $("api-status").textContent = ready
    ? `On, using ${model}. ${money(spent)} of this month's ${money(limit)} limit used.`
    : "Off. The app never calls the paid API until you add your own key.";
}

const typed = (id) => {
  const value = $(id).value.trim();
  return value ? readNumber(value) : null;
};

$("plan-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const meals = [...document.querySelectorAll('#plan-meals [aria-pressed="true"]')].map((b) => b.textContent);
  const kcal = typed("plan-kcal");
  const protein = typed("plan-protein");
  if (Number.isNaN(kcal) || Number.isNaN(protein)) return say("plan-message", "Enter calories and protein as numbers.", true);
  const { from, to } = week;
  busy = true;
  $("plan-go").disabled = true;
  say("plan-message", "Planning… this takes a minute or two. Keep the app open.");
  let message;
  let failed = false;
  try {
    const done = await api("POST", "/generate", { from, to, meals, kcal, protein });
    message = [
      `Planned ${done.planned} of ${done.wanted} meals for ${money(done.cost)}.`,
      !done.cookidoo && "Cookidoo did not answer, so none are from there.",
    ].filter(Boolean).join(" ");
  } catch (error) {
    message = error.message;
    failed = true;
  }
  // The meals may have been saved even if the answer was lost, so the week is read again.
  await week.reload().catch(() => {});
  busy = false;
  $("plan-go").disabled = false;
  say("plan-message", message, failed);
});

for (const button of document.querySelectorAll("#plan-meals button")) {
  button.addEventListener("click", () => {
    button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
  });
}

$("plan-ask").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(ASK);
    say("plan-message", "Copied. Paste it into a chat with Claude.");
  } catch {
    say("plan-message", `Ask Claude: “${ASK}”`);
  }
});
