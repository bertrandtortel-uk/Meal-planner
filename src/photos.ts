// The dish photos. A Cookidoo recipe has its own; any other dish gets that of a similar Cookidoo recipe.
// Only their addresses are kept: the phone loads the pictures from Cookidoo.
import { z } from "zod";
import { cookidoo, NOT_FOUND } from "./cookidoo/api";
import type { CookidooEnv } from "./cookidoo/env";
import type { RecipeDetails } from "./cookidoo/shapes";
import { HOUSE_PHOTOS } from "./house-photos";

export const photosInput = z.object({ urls: z.array(z.string().max(500)).max(100) });

/** A dish with no Cookidoo link is asked for by its name, after this. */
const BY_NAME = "name:";

/** Photos looked up on Cookidoo in one request, to go easy on it. The app asks again for the rest. */
const LOOKUPS = 6;

const recipeId = (url: string) => /^https?:\/\/(?:[\w-]+\.)*cookidoo\.[^?#]*\/(r\d+)(?:[/?#]|$)/i.exec(url)?.[1];

const IMAGES = "https://assets.tmecosys.com/";

/** The picture's address, with {transformation} where the size goes. "" if there is none on the expected host. */
function photoOf(details: Pick<RecipeDetails, "descriptiveAssets">): string {
  const first = details.descriptiveAssets?.[0];
  const image = first?.square ?? first?.landscape ?? first?.portrait ?? "";
  return image.startsWith(IMAGES) ? image : "";
}

const ownPhotos = new Map(
  Object.entries(HOUSE_PHOTOS).map(([name, path]) => [
    BY_NAME + name.toLowerCase(),
    `${IMAGES}image/upload/{transformation}/img/${path}`,
  ]),
);

/** What a photo is kept under: the recipe's number on Cookidoo, or else the dish's name. */
function keyOf(wanted: string): string | undefined {
  if (!wanted.startsWith(BY_NAME)) return recipeId(wanted);
  const name = wanted.slice(BY_NAME.length).trim().toLowerCase();
  return name ? BY_NAME + name : undefined;
}

/**
 * The photo of the first Cookidoo recipe found for a dish's name. Cookidoo wants every word to match, so a name it
 * does not know is tried again without what comes "with" it, and then as its last two words ("lentil dhal").
 */
async function photoByName(env: CookidooEnv, name: string): Promise<string> {
  const dish = name.split(/,| with /)[0]!;
  for (const query of new Set([name, dish, dish.split(/\s+/).slice(-2).join(" ")])) {
    const found = await cookidoo<{ data?: { image?: string }[] }>(env, "search", {
      anonymous: true,
      query: { query, languages: env.COOKIDOO_LANGUAGE.split("-")[0], limit: "5" },
    });
    const image = found.data?.find((hit) => hit.image?.startsWith(IMAGES))?.image;
    if (image) return image;
  }
  return "";
}

/** The photo of each link or name that is known by now, and those still to be looked up. */
export async function findPhotos(
  env: CookidooEnv,
  urls: string[],
): Promise<{ photos: Record<string, string>; pending: string[] }> {
  const wanted = urls.map((url) => ({ url, id: keyOf(url) }));
  const { results } = await env.DB.prepare("SELECT id, image FROM cookidoo_images WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(wanted.flatMap((w) => w.id ?? [])))
    .all<{ id: string; image: string }>();
  const known = new Map([...results.map((r) => [r.id, r.image] as const), ...ownPhotos]);
  const missing = [...new Set(wanted.flatMap((w) => (w.id && !known.has(w.id) ? [w.id] : [])))];
  const found: [string, string][] = [];
  for (const id of missing.slice(0, LOOKUPS)) {
    try {
      const image = id.startsWith(BY_NAME)
        ? await photoByName(env, id.slice(BY_NAME.length))
        : photoOf(await cookidoo<RecipeDetails>(env, "recipe", { id, anonymous: true }));
      found.push([id, image]);
    } catch (error) {
      // A recipe that is gone is remembered. Anything else is tried again another time.
      if (error instanceof Error && error.message === NOT_FOUND) found.push([id, ""]);
      else console.error("Cookidoo photo", id, error);
    }
  }
  if (found.length) {
    await env.DB.prepare(
      `INSERT OR REPLACE INTO cookidoo_images (id, image) SELECT value ->> 0, value ->> 1 FROM json_each(?)`,
    )
      .bind(JSON.stringify(found))
      .run();
  }
  for (const [id, image] of found) known.set(id, image);
  const later = new Set(missing.slice(LOOKUPS));
  return {
    photos: Object.fromEntries(wanted.flatMap((w) => (w.id && known.get(w.id) ? [[w.url, known.get(w.id)!]] : []))),
    pending: wanted.flatMap((w) => (w.id && later.has(w.id) ? [w.url] : [])),
  };
}
