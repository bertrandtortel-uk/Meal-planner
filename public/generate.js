// The "Plan with Claude" block on the Week screen, and its status in Settings.
import { $, api, el, formatDate, localToday, readNumber, say } from "./common.js";

const DAY_KINDS = [["", "Usual"], ["quick", "Quick"], ["cook", "Time to cook"], ["out", "Out for dinner"]];

let week; // { from, to, reload }, for the week on screen
let ready = false; // whether the app has a key to plan with itself
let busy = false;
let filled = false; // the targets are filled in once, so typing is not overwritten

const money = (dollars) => `$${dollars.toFixed(2)}`;

/** Sets the block up for the week shown. Past days are not planned. */
/** A row for each day still to plan. What was chosen stays while the same days are shown. */
function drawDays(from, to) {
  if ($("plan-days").dataset.days === `${from} ${to}`) return;
  $("plan-days").dataset.days = `${from} ${to}`;
  const rows = [];
  for (let day = new Date(`${from}T12:00:00Z`); day.toISOString().slice(0, 10) <= to; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const select = el("select", { id: `plan-day-${date}` }, ...DAY_KINDS.map(([value, text]) => el("option", { value }, text)));
    select.dataset.date = date;
    rows.push(el("div", { className: "day-pick" }, el("label", { htmlFor: select.id }, formatDate(date)), select));
  }
  $("plan-days").replaceChildren(...rows);
}

export async function openPlanButton(start, end, reload) {
  const today = localToday();
  week = { from: start < today ? today : start, to: end, reload };
  if (end >= today) drawDays(week.from, end);
  $("plan-block").hidden = end < today;
  if (busy) return;
  say("plan-message", "");
  try {
    const status = await api("GET", "/generate");
    ready = status.ready;
    $("plan-go").textContent = ready ? "Plan the empty meals" : "Copy what to ask Claude";
    $("plan-hint").textContent = ready
      ? `Fills the empty meals of this week. About 20 to 30 cents a time; ${money(status.spent)} of ${money(status.limit)} used this month.`
      : "Choose what you want, then paste it into a chat with Claude. To plan from here instead, set up the API key in Settings.";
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
  const wishes = [...document.querySelectorAll('#plan-wishes [aria-pressed="true"]')].map((b) => b.textContent);
  const note = $("plan-note").value.trim();
  const days = Object.fromEntries(
    [...document.querySelectorAll("#plan-days select")].filter((s) => s.value).map((s) => [s.dataset.date, s.value]),
  );
  if (!ready) return copyAsk({ from, to, meals, kcal, protein, wishes, note, days });
  busy = true;
  $("plan-go").disabled = true;
  say("plan-message", "Planning… this takes a minute or two. Keep the app open.");
  let message;
  let failed = false;
  try {
    const done = await api("POST", "/generate", { from, to, meals, kcal, protein, wishes, note, days });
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

for (const button of document.querySelectorAll("#plan-meals button, #plan-wishes button")) {
  button.addEventListener("click", () => {
    button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
  });
}

/** Without a key, the same choices go into a request to paste into a chat. */
async function copyAsk({ from, to, meals, kcal, protein, wishes, note, days }) {
  const text = [
    `Plan the empty meals from ${from} to ${to} in Meal Planner: ${meals.join(", ").toLowerCase()}.`,
    "Use my goal and targets from Fit Feeder, and suit the recipes to my kitchen equipment.",
    (kcal || protein) && `Daily targets: ${[kcal && `${kcal} kcal`, protein && `${protein} g protein`].filter(Boolean).join(", ")}.`,
    wishes.length && `This week: ${wishes.join(", ").toLowerCase()}.`,
    note && `Also: ${note}`,
    ...Object.entries(days).map(([date, kind]) => `${formatDate(date)}: ${DAY_KINDS.find(([value]) => value === kind)[1].toLowerCase()}.`),
  ].filter(Boolean).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    say("plan-message", "Copied. Paste it into a chat with Claude.");
  } catch {
    say("plan-message", `Ask Claude: “${text}”`);
  }
}
