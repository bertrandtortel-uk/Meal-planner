// The few Cookidoo calls the tools need. Paths are read from Cookidoo's own directory files, as its app does.
import { accessToken } from "./auth";
import { CookidooError, type CookidooEnv } from "./env";

/** For each call: the service that lists it, and its name in that list. */
const LINKS = {
  recipe: ["recipes/recipe", "recipe:details"],
  search: ["search", "search:home"],
  week: ["planning", "planning:api-my-week-from-date"],
  addToDay: ["planning", "planning:api-my-day"],
  removeFromDay: ["planning", "planning:api-my-day-recipes"],
  shopping: ["shopping", "pantry:home"],
  addRecipes: ["shopping", "pantry:recipe-ingredients"],
  removeRecipes: ["shopping", "pantry:remove-recipe"],
  addItems: ["shopping", "pantry:add-additional-items-v2"],
  savedLists: ["organize", "organize:api-custom-list"],
  collections: ["organize", "organize:api-managed-list"],
} as const;

export const NOT_FOUND = "Cookidoo found nothing for that.";

/** Cookidoo answers 403 to a request that does not say what is asking, and a Worker says nothing by itself. */
const AGENT = { "User-Agent": "meal-planner/1.0" };

const directories = new Map<string, Record<string, { href?: string } | { href?: string }[]>>();

/** Fills a path such as /planning/{lang}/api/my-day/{dayKey}. */
async function path(env: CookidooEnv, call: keyof typeof LINKS, values: { day?: string; id?: string }): Promise<string> {
  const [service, name] = LINKS[call];
  const url = `${env.COOKIDOO_URL}/${service}/.well-known/home`;
  let links = directories.get(url);
  if (!links) {
    const response = await fetch(url, { headers: { ...AGENT, Accept: "application/json" } });
    if (!response.ok) throw new CookidooError(`Could not reach Cookidoo (status ${response.status}).`);
    links = ((await response.json()) as { _links?: typeof links })._links ?? {};
    directories.set(url, links);
  }
  const link = links[name];
  const href = Array.isArray(link) ? link[0]?.href : link?.href;
  if (!href) throw new CookidooError(`Cookidoo no longer offers ${name}. The connector needs an update.`);
  const known: Record<string, string | undefined> = {
    lang: call === "search" ? env.COOKIDOO_LANGUAGE.split("-")[0] : env.COOKIDOO_LANGUAGE,
    id: values.id,
    dayKey: values.day,
    recipeId: values.id,
  };
  return href
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(/\{[?&].*$/, "")
    .replace(/\{(\/?)(\w+)\}/g, (_, slash: string, token: string) => {
      const value = known[token];
      if (value === undefined) throw new CookidooError(`Cookidoo changed the address of ${name}. The connector needs an update.`);
      return (slash ? "/" : "") + encodeURIComponent(value);
    });
}

type Options = {
  method?: string;
  day?: string;
  id?: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
  accept?: string;
  /** Recipes and search are open to anyone, so they are read without signing in. */
  anonymous?: boolean;
};

export async function cookidoo<T>(env: CookidooEnv, call: keyof typeof LINKS, options: Options = {}): Promise<T> {
  const url = new URL((await path(env, call, options)).replace(/^\/*/, "/"), env.COOKIDOO_URL);
  for (const [key, value] of Object.entries(options.query ?? {})) if (value) url.searchParams.set(key, value);
  const send = async (fresh: boolean) =>
    fetch(url, {
      method: options.method ?? "GET",
      headers: {
        ...AGENT,
        Accept: options.accept ?? "application/json",
        ...(options.anonymous ? {} : { Authorization: `Bearer ${await accessToken(env, fresh)}` }),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      redirect: "manual",
    });
  let response = await send(false);
  if (response.status === 401 && !options.anonymous) response = await send(true);
  if (response.status === 404) throw new CookidooError(NOT_FOUND);
  if (!response.ok) throw new CookidooError(`Cookidoo refused the request (status ${response.status}).`);
  return (response.status === 204 ? {} : await response.json()) as T;
}
