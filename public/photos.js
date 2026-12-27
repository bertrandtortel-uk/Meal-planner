// Dish photos. A frame is drawn at once, and the picture is put in it when its address is known.
import { api, el } from "./common.js";

const SIZES = { small: "t_web_shared_recipe_221x240", large: "t_web_rdp_recipe_584x480_1_5x" };
const known = new Map(); // recipe link or "name:…" -> picture address, or "" when there is none
let waiting = []; // frames still without an address
let asking = false;

export const isCookidoo = (r) => /^https?:\/\/([\w-]+\.)*cookidoo\./i.test(r?.url ?? "");

function fill({ frame, url, size }) {
  const address = known.get(url);
  if (!address) return;
  const img = el("img", { alt: "", loading: "lazy", decoding: "async", src: address.replace("{transformation}", SIZES[size]) });
  img.onerror = () => img.remove();
  frame.append(img);
}

async function ask() {
  if (asking) return;
  asking = true;
  try {
    let urls;
    while ((urls = [...new Set(waiting.map((w) => w.url))].slice(0, 100)).length) {
      const { photos, pending } = await api("POST", "/photos", { urls });
      const later = new Set(pending);
      for (const url of urls) if (!later.has(url)) known.set(url, photos[url] ?? "");
      waiting.filter((w) => known.has(w.url)).forEach(fill);
      waiting = waiting.filter((w) => !known.has(w.url));
    }
  } catch {
    // Photos are extra: the next screen tries again.
    waiting = [];
  }
  asking = false;
}

/** A frame for a recipe's photo, with a plain fork and knife until there is one. */
export function photo(recipe, size = "small") {
  const frame = el("span", { className: `photo ${size}` });
  frame.innerHTML = '<svg class="glyph" aria-hidden="true"><use href="/icons.svg#recipes"></use></svg>';
  // A dish that is not from Cookidoo is looked up by its name, and gets the photo of a similar one.
  const url = isCookidoo(recipe) ? recipe.url : recipe?.name && `name:${recipe.name}`;
  if (!url) return frame;
  const wanted = { frame, url, size };
  if (known.has(url)) fill(wanted);
  else {
    waiting.push(wanted);
    // After the whole screen is drawn, so that one request covers it.
    queueMicrotask(ask);
  }
  return frame;
}
