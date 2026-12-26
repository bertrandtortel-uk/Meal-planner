export type Env = {
  DB: D1Database;
  COOKIDOO_URL: string;
  COOKIDOO_LANGUAGE: string;
  COOKIDOO_COUNTRY: string;
  /** Only the tests change this. */
  CIAM_URL?: string;
  COOKIDOO_EMAIL?: string;
  COOKIDOO_PASSWORD?: string;
  CONNECTOR_KEY?: string;
};

/** A mistake or failure that Claude should read and pass on. */
export class CookidooError extends Error {}
