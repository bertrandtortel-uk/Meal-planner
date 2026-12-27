import { $, api, say, show } from "./common.js";
import { showApiStatus } from "./generate.js";
import { openKitchen } from "./kitchen.js";
import { openWeek } from "./meals.js";
import { openRecipes } from "./recipes.js";
import { openShop } from "./shop.js";
import { openStock } from "./stock.js";

async function refreshKey(newKey = "") {
  const { createdAt } = await api("GET", "/claude-key");
  $("key-status").textContent = createdAt
    ? `Your key was created on ${new Date(createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. A new key stops the old one from working.`
    : "Claude needs a key to read your entries and add new ones.";
  $("create-key").textContent = createdAt ? "Replace key" : "Create key";
  $("delete-key").hidden = !createdAt;
  $("claude-key").value = newKey;
  $("key-row").hidden = !newKey;
}

async function openSettings() {
  await refreshKey();
  await showApiStatus();
  say("claude-message", "");
  show("settings");
}

/** Opens a tab, or the sign-in or problem screen when that fails. */
async function open(tab) {
  try {
    await tab();
  } catch (error) {
    if (error.status === 401) return show("login");
    $("problem-text").textContent = error.message;
    show("problem");
  }
}

const start = () => open(openRecipes);

const tabs = { week: openWeek, recipes: openRecipes, shop: openShop, stock: openStock, kitchen: openKitchen, settings: openSettings };
for (const button of document.querySelectorAll("#tabs button")) {
  button.addEventListener("click", () => open(tabs[button.dataset.tab]));
}

// The phone can keep the app open for days, and Claude may have changed the plan meanwhile.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (!$("week").hidden) openWeek().catch(() => {});
  if (!$("recipes").hidden) openRecipes().catch(() => {});
});

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  say("login-message", "");
  try {
    await api("POST", "/login", { passphrase: $("passphrase").value });
    $("passphrase").value = "";
    await start();
  } catch (error) {
    say("login-message", error.message, true);
  }
});

$("sign-out").addEventListener("click", async () => {
  try {
    await api("POST", "/logout");
    show("login");
  } catch (error) {
    say("claude-message", error.message, true);
  }
});

/** Runs a step on the settings screen with its buttons disabled, and shows any error. */
async function claudeStep(action, doneText = "") {
  const buttons = [$("create-key"), $("delete-key")];
  for (const button of buttons) button.disabled = true;
  try {
    await action();
    say("claude-message", doneText);
  } catch (error) {
    if (error.status === 401) show("login");
    else say("claude-message", error.message, true);
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

$("mcp-url").value = `${location.origin}/mcp`;
$("create-key").addEventListener("click", () =>
  claudeStep(async () => refreshKey((await api("POST", "/claude-key")).key), "Copy the key into Claude before you leave this screen."),
);
$("delete-key").addEventListener("click", () =>
  claudeStep(async () => {
    await api("DELETE", "/claude-key");
    await refreshKey();
  }, "Disconnected. The old key no longer works."),
);
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const input = $(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(input.value);
      say("claude-message", "Copied.");
    } catch {
      input.select();
      say("claude-message", "Press and hold the text to copy it.", true);
    }
  });
}

$("retry").addEventListener("click", start);

start();
