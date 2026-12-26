import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "./index";

const COOKIE = "session";
const SESSION_SECONDS = 365 * 24 * 60 * 60;
const MIN_PASSPHRASE = 12;
const MAX_FAILURES = 10;
const WINDOW_SECONDS = 15 * 60;

const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);

function hmacKey(passphrase: string) {
  return crypto.subtle.importKey("raw", encoder.encode(passphrase), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

const toHex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

// The session is "<expiry>.<signature>", signed with the passphrase.
// Changing the passphrase therefore signs every device out.
async function createSession(passphrase: string): Promise<string> {
  const expiry = String(now() + SESSION_SECONDS);
  return `${expiry}.${toHex(await crypto.subtle.sign("HMAC", await hmacKey(passphrase), encoder.encode(expiry)))}`;
}

async function isValidSession(session: string | undefined, passphrase: string): Promise<boolean> {
  const match = /^(\d+)\.([0-9a-f]{64})$/.exec(session ?? "");
  if (!match || Number(match[1]) < now()) return false;
  const signature = Uint8Array.from(match[2]!.match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.verify("HMAC", await hmacKey(passphrase), signature, encoder.encode(match[1]!));
}

async function samePassphrase(given: string, expected: string): Promise<boolean> {
  // Compare signatures of a fixed message, so timing reveals nothing about the passphrase.
  if (given === "") return false;
  const message = encoder.encode("login");
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(expected), message);
  return crypto.subtle.verify("HMAC", await hmacKey(given), signature, message);
}

export const requirePassphraseSet: MiddlewareHandler<AppEnv> = async (c, next) => {
  if ((c.env.APP_PASSPHRASE ?? "").length < MIN_PASSPHRASE) {
    return c.json({ error: `Set the APP_PASSPHRASE secret to at least ${MIN_PASSPHRASE} characters.` }, 503);
  }
  await next();
};

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await isValidSession(getCookie(c, COOKIE), c.env.APP_PASSPHRASE))) {
    return c.json({ error: "Please sign in." }, 401);
  }
  await next();
};

export async function login(c: Context<AppEnv>) {
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const since = now() - WINDOW_SECONDS;
  const failures = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at > ?")
    .bind(ip, since)
    .first<number>("n");
  if ((failures ?? 0) >= MAX_FAILURES) {
    return c.json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  }

  const body = await c.req.json<{ passphrase?: unknown }>().catch(() => null);
  const given = typeof body?.passphrase === "string" ? body.passphrase : "";
  if (!(await samePassphrase(given, c.env.APP_PASSPHRASE))) {
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM login_failures WHERE at <= ?").bind(since),
      c.env.DB.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, now()),
    ]);
    return c.json({ error: "That passphrase isn't right." }, 401);
  }

  setCookie(c, COOKIE, await createSession(c.env.APP_PASSPHRASE), {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  return c.json({ ok: true });
}

export function logout(c: Context<AppEnv>) {
  deleteCookie(c, COOKIE, { path: "/", secure: true });
  return c.json({ ok: true });
}
