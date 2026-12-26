import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./index";

async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return new Uint8Array(digest).toHex();
}

/** Returns when the current key was created, or null if there is none. */
export function getClaudeKey(db: D1Database): Promise<string | null> {
  return db.prepare("SELECT created_at FROM claude_key").first<string>("created_at");
}

/** Makes a new key, which replaces any earlier one. The key itself cannot be read back later. */
export async function createClaudeKey(db: D1Database): Promise<string> {
  const key = `meal_${crypto.getRandomValues(new Uint8Array(32)).toHex()}`;
  await db.prepare("INSERT OR REPLACE INTO claude_key (id, hash) VALUES (1, ?)").bind(await hashKey(key)).run();
  return key;
}

export async function deleteClaudeKey(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM claude_key").run();
}

/** Accepts the key in the Authorization header, with or without "Bearer", or in X-API-Key. */
export const requireClaudeKey: MiddlewareHandler<AppEnv> = async (c, next) => {
  // Claude's connector form offers all of these, and some add "Bearer" to a value that already has it.
  const sent = `${c.req.header("authorization") ?? ""} ${c.req.header("x-api-key") ?? ""}`;
  const key = /\bmeal_[0-9a-f]{64}\b/.exec(sent)?.[0];
  const known =
    key && (await c.env.DB.prepare("SELECT 1 FROM claude_key WHERE hash = ?").bind(await hashKey(key)).first());
  if (!known) {
    c.header("WWW-Authenticate", "Bearer");
    return c.json({ error: "This needs a valid API key. Create one in the app under Settings." }, 401);
  }
  await next();
};
