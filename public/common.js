export const $ = (id) => document.getElementById(id);
const TABS = ["recipes", "week", "stock", "kitchen", "shop", "settings"];
const SUB_SCREENS = ["meal", "recipe", "recipe-edit", "dislike", "stock-item"]; // reached from a tab, and keep it highlighted
let tab = "recipes";

/** The tab last shown, which is where Back goes. */
export const currentTab = () => tab;

/** Shows one screen. The tab bar is left off the editing screens, so an edit is not left by accident. */
export function show(screen) {
  for (const main of document.querySelectorAll("main")) main.hidden = main.id !== screen;
  if (TABS.includes(screen)) tab = screen;
  $("tabs").hidden = !TABS.includes(screen) && !SUB_SCREENS.includes(screen);
  for (const button of document.querySelectorAll("#tabs button")) {
    button.toggleAttribute("aria-current", button.dataset.tab === tab);
  }
  window.scrollTo({ top: 0 });
}

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError("No connection. Check your signal and try again.", 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error ?? "Something went wrong. Please try again.", response.status);
  return data;
}

export function say(id, text, isError = false) {
  $(id).textContent = text;
  $(id).classList.toggle("error", isError);
}

export function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDate(date) {
  const [y, m, d] = date.split("-").map(Number);
  const options = { weekday: "short", day: "numeric", month: "short" };
  if (y !== new Date().getFullYear()) options.year = "numeric";
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", options);
}

export function span(className, text) {
  const element = document.createElement("span");
  element.className = className;
  element.textContent = text;
  return element;
}

/** Creates an element. Names that are not DOM properties, such as aria-label, become attributes. */
export function el(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name in element) element[name] = value;
    else element.setAttribute(name, value);
  }
  element.append(...children.filter((child) => child !== null && child !== undefined && child !== "" && child !== false));
  return element;
}

/** Reads a decimal typed with a point or a comma. Anything else is NaN. */
export function readNumber(value) {
  const text = value.trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

/** Runs an action, and shows any error in the message line or the sign-in screen. Returns whether it worked. */
export async function attempt(messageId, action) {
  try {
    await action();
    return true;
  } catch (error) {
    if (error.status === 401) show("login");
    else say(messageId, error.message, true);
    return false;
  }
}

/** Makes a button ask for a second tap within a few seconds when there is something to warn about. */
export function onConfirmedClick(button, warning, action) {
  let armed;
  const label = button.textContent;
  const disarm = () => {
    clearTimeout(armed);
    armed = undefined;
    button.textContent = label;
  };
  button.onclick = async () => {
    const text = warning();
    if (text && !armed) {
      button.textContent = text;
      armed = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    button.disabled = true;
    try {
      await action();
    } finally {
      button.disabled = false;
    }
  };
}
