// Signs in to Cookidoo the way its Android app does (OAuth2 authorization code with PKCE) and keeps the tokens.
// The flow follows https://github.com/miaucl/cookidoo-api (MIT).
import { CookidooError, type Env } from "./env";

const CIAM = "https://ciam.prod.cookidoo.vorwerk-digital.com";
const CLIENT_ID = "mobile-android";
const REDIRECT_URI = "com.vorwerk.cookidoo://code-grant";
/** The login pages are behind a bot filter that turns away unknown clients. */
const BROWSER = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
};
/** After a rejected password, wait before trying again, so that Cookidoo does not lock the account. */
const RETRY_AFTER_MS = 30 * 60 * 1000;

type Session = {
  account: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  blocked_until: number;
};
type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number };

let pending: Promise<string> | null = null;

/** Returns an access token. `fresh` drops the stored one, after Cookidoo has refused it. */
export function accessToken(env: Env, fresh = false): Promise<string> {
  return (pending ??= signedIn(env, fresh).finally(() => (pending = null)));
}

async function signedIn(env: Env, fresh: boolean): Promise<string> {
  const { COOKIDOO_EMAIL: email, COOKIDOO_PASSWORD: password } = env;
  if (!email || !password) {
    throw new CookidooError("Add the COOKIDOO_EMAIL and COOKIDOO_PASSWORD secrets to the cookidoo-mcp Worker.");
  }
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY CHECK (id = 1), account TEXT NOT NULL, access_token TEXT NOT NULL, refresh_token TEXT NOT NULL, expires_at INTEGER NOT NULL, blocked_until INTEGER NOT NULL)",
  ).run();
  // A changed email or password starts over.
  const account = await sha256(`${email}\n${password}`, "hex");
  const stored = await env.DB.prepare("SELECT * FROM session WHERE account = ?").bind(account).first<Session>();
  if (stored?.access_token && !fresh && stored.expires_at - Date.now() > 5 * 60 * 1000) return stored.access_token;
  if (stored && stored.blocked_until > Date.now()) {
    throw new CookidooError(
      "Cookidoo rejected the sign-in a short while ago. Check the email and password secrets, or try again in 30 minutes.",
    );
  }

  const ciam = env.CIAM_URL || CIAM;
  const discovery = await fetch(`${ciam}/.well-known/openid-configuration`, { headers: BROWSER });
  if (!discovery.ok) throw new CookidooError(`Could not reach Cookidoo's sign-in service (status ${discovery.status}).`);
  const endpoints = (await discovery.json()) as { authorization_endpoint: string; token_endpoint: string };
  // Tokens only ever go to the sign-in service itself.
  for (const url of Object.values({ a: endpoints.authorization_endpoint, t: endpoints.token_endpoint })) {
    if (new URL(url).origin !== new URL(ciam).origin) throw new CookidooError("Cookidoo's sign-in service has moved.");
  }

  let tokens: Tokens | null = null;
  if (stored?.refresh_token) {
    tokens = await exchange(endpoints.token_endpoint, {
      grant_type: "refresh_token",
      refresh_token: stored.refresh_token,
    });
  }
  if (!tokens) {
    try {
      tokens = await logIn(env, ciam, endpoints, email, password);
    } catch (error) {
      if (error instanceof RejectedPassword) await save(env, account, {}, Date.now() + RETRY_AFTER_MS);
      throw error;
    }
  }
  if (!tokens?.access_token) throw new CookidooError("Cookidoo did not return a sign-in token.");
  await save(env, account, { refresh_token: stored?.refresh_token, ...tokens }, 0);
  return tokens.access_token;
}

async function save(env: Env, account: string, tokens: Tokens, blockedUntil: number): Promise<void> {
  await env.DB.prepare("INSERT OR REPLACE INTO session VALUES (1, ?, ?, ?, ?, ?)")
    .bind(
      account,
      tokens.access_token ?? "",
      tokens.refresh_token ?? "",
      Date.now() + (tokens.expires_in ?? 43200) * 1000,
      blockedUntil,
    )
    .run();
}

async function exchange(endpoint: string, fields: Record<string, string>): Promise<Tokens | null> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: BROWSER,
    body: new URLSearchParams({ client_id: CLIENT_ID, ...fields }),
    redirect: "manual",
  });
  return response.ok ? ((await response.json()) as Tokens) : null;
}

class RejectedPassword extends CookidooError {}

async function logIn(
  env: Env,
  ciam: string,
  endpoints: { authorization_endpoint: string; token_endpoint: string },
  email: string,
  password: string,
): Promise<Tokens | null> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(12)));
  const authorize = new URL(endpoints.authorization_endpoint);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    market: env.COOKIDOO_COUNTRY,
    scope: "openid profile email offline offline_access",
    state,
    code_challenge: await sha256(verifier, "base64url"),
    code_challenge_method: "S256",
    ui_locales: env.COOKIDOO_LANGUAGE,
  }).toString();

  // The sign-in page is on a second Vorwerk address. Each address keeps its own cookies.
  const jars = new Map<string, Map<string, string>>();
  const allowed = (url: URL) =>
    url.origin === new URL(ciam).origin || (url.protocol === "https:" && /\.(vorwerk|vorwerk-digital)\.com$/.test(url.hostname));
  /** Follows redirects by hand, to keep cookies and to stop at the app's own address. */
  async function browse(url: string, body?: URLSearchParams): Promise<{ page: string; callback?: URL; status: number }> {
    for (let hop = 0; hop < 10; hop++) {
      const target = new URL(url);
      if (!allowed(target)) throw new CookidooError("Cookidoo's sign-in led to another site.");
      const cookies = jars.get(target.origin) ?? new Map<string, string>();
      jars.set(target.origin, cookies);
      const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
      const response = await fetch(target, {
        method: body ? "POST" : "GET",
        headers: cookie ? { ...BROWSER, Cookie: cookie } : BROWSER,
        body,
        redirect: "manual",
      });
      for (const line of response.headers.getSetCookie()) {
        const match = /^([^=;]+)=([^;]*)/.exec(line);
        if (match) cookies.set(match[1]!, match[2]!);
      }
      const location = response.headers.get("Location");
      if (response.status < 300 || response.status >= 400 || !location) {
        return { page: await response.text(), status: response.status };
      }
      if (location.startsWith(REDIRECT_URI)) return { page: "", callback: new URL(location), status: response.status };
      url = new URL(location, target).toString();
      body = undefined;
    }
    throw new CookidooError("Cookidoo's sign-in redirected too many times.");
  }

  const form = await browse(authorize.toString());
  const requestId =
    /<input[^>]*name=["']requestId["'][^>]*value=["']([^"']+)["']/.exec(form.page)?.[1] ??
    /<input[^>]*value=["']([0-9a-f-]{36})["'][^>]*name=["']requestId["']/.exec(form.page)?.[1];
  if (!requestId) {
    throw new CookidooError(
      `Could not open Cookidoo's sign-in page (status ${form.status}). Its bot filter may be blocking this server.`,
    );
  }
  const result = await browse(
    `${ciam}/login-srv/login`,
    new URLSearchParams({ requestId, username: email, password }),
  );
  const code = result.callback?.searchParams.get("code");
  if (!code || result.callback?.searchParams.get("state") !== state) {
    throw new RejectedPassword("Cookidoo did not accept the email and password.");
  }
  return exchange(endpoints.token_endpoint, {
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
}

function base64url(bytes: Uint8Array): string {
  return bytes.toBase64({ alphabet: "base64url", omitPadding: true });
}

export async function sha256(value: string, encoding: "hex" | "base64url"): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return encoding === "hex" ? digest.toHex() : base64url(digest);
}
