// What a long press on a planned meal offers: another dish picked by Claude, or one chosen by hand.
import { $, api, formatDate, say } from "./common.js";

let chosen; // { meal, reload, change }, for the meal held
let picked = null; // the dish Claude put there, while the swap can still be undone
let busy = false;

/** "reload" reads the week again; "change" opens the form for another dish. */
export function openSwap(meal, actions) {
  if ($("swap").open) return;
  // One pick at a time: the sheet comes back as it is until the last one is done.
  if (!busy) {
    chosen = { meal, ...actions };
    picked = null;
    draw(meal.title, "");
  }
  $("swap").showModal();
}

/** The sheet before a pick (the two choices), during it, or after it (undo). */
function draw(title, message, isError = false) {
  const { meal } = chosen;
  $("swap-when").textContent = `${meal.meal}, ${formatDate(meal.date)}`;
  $("swap-title").textContent = title;
  say("swap-message", message, isError);
  $("swap-choices").hidden = Boolean(picked);
  $("swap-undo").hidden = !picked;
  $("swap-auto").disabled = $("swap-manual").disabled = $("swap-undo").disabled = busy;
  $("swap-close").textContent = picked ? "Done" : busy ? "Close" : "Cancel";
}

$("swap-auto").addEventListener("click", async () => {
  const { meal, reload } = chosen;
  busy = true;
  draw(meal.title, "Picking something else… about a minute. Keep the app open.");
  let message;
  let failed = false;
  try {
    const done = await api("POST", `/meals/${meal.id}/swap`);
    picked = done.meal;
    message = `In place of ${meal.title}. Cost $${done.cost.toFixed(2)}.`;
  } catch (error) {
    message = error.message;
    failed = true;
  }
  // The meal may have been changed even if the answer was lost, so the week is read again.
  await reload().catch(() => {});
  busy = false;
  draw(picked?.title ?? meal.title, message, failed);
});

$("swap-undo").addEventListener("click", async () => {
  const { meal, reload } = chosen;
  busy = true;
  draw(picked.title, "Putting it back…");
  let message = "Put back.";
  let failed = false;
  try {
    await api("DELETE", `/meals/${picked.id}`);
    await api("PUT", `/meals/${meal.id}`, {
      date: meal.date,
      meal: meal.meal,
      title: meal.title,
      recipeId: meal.recipeId,
      kcal: meal.ownKcal,
      protein: meal.ownProtein,
      ingredients: meal.ingredients,
      note: meal.note,
    });
    picked = null;
  } catch (error) {
    message = error.message;
    failed = true;
  }
  await reload().catch(() => {});
  busy = false;
  draw(picked?.title ?? meal.title, message, failed);
});

$("swap-manual").addEventListener("click", () => {
  $("swap").close();
  chosen.change();
});
$("swap-close").addEventListener("click", () => $("swap").close());
// A tap outside the sheet closes it.
$("swap").addEventListener("click", (event) => {
  if (event.target === $("swap") && event.offsetY < 0) $("swap").close();
});
