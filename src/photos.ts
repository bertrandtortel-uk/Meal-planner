// The dish photos for Cookidoo recipes. Only their addresses are kept: the phone loads the pictures from Cookidoo.
import { z } from "zod";
import { cookidoo, NOT_FOUND } from "./cookidoo/api";
import type { CookidooEnv } from "./cookidoo/env";
import type { RecipeDetails } from "./cookidoo/shapes";

export const photosInput = z.object({ urls: z.array(z.string().max(500)).max(100) });

/** Photos looked up on Cookidoo in one request, to go easy on it. The app asks again for the rest. */
const LOOKUPS = 6;

const recipeId = (url: string) => /^https?:\/\/(?:[\w-]+\.)*cookidoo\.[^?#]*\/(r\d+)(?:[/?#]|$)/i.exec(url)?.[1];

/** The picture's address, with {transformation} where the size goes. "" if there is none on the expected host. */
function photoOf(details: RecipeDetails): string {
  const first = details.descriptiveAssets?.[0];
  const image = first?.square ?? first?.landscape ?? first?.portrait ?? "";
  return image.startsWith("https://assets.tmecosys.com/") ? image : "";
}

/** The photo of each link that is known by now, and the links still to be looked up. */
export async function findPhotos(
  env: CookidooEnv,
  urls: string[],
): Promise<{ photos: Record<string, string>; pending: string[] }> {
  const wanted = urls.map((url) => ({ url, id: recipeId(url) }));
  const { results } = await env.DB.prepare("SELECT id, image FROM cookidoo_images WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(wanted.flatMap((w) => w.id ?? [])))
    .all<{ id: string; image: string }>();
  const known = new Map(results.map((r) => [r.id, r.image]));
  const missing = [...new Set(wanted.flatMap((w) => (w.id && !known.has(w.id) ? [w.id] : [])))];
  const found: [string, string][] = [];
  for (const id of missing.slice(0, LOOKUPS)) {
    try {
      found.push([id, photoOf(await cookidoo<RecipeDetails>(env, "recipe", { id, anonymous: true }))]);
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
