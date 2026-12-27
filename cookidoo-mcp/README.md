# Cookidoo connector

> The same tools are now part of the Meal planner connector (`src/cookidoo/`), which is the one to use. This separate Worker is kept until it is deleted.

A small MCP server that lets Claude use your own Cookidoo (Thermomix) account. It is separate from the meal planner app: its own Cloudflare Worker, secrets and database.

Claude can search recipes (also by ingredient) and read ingredients, servings, time, kcal and protein **without your Cookidoo sign-in**, because Cookidoo serves those to anyone. With your sign-in added it can also see your saved lists, and read or change My Week and the Cookidoo shopping list. It does not return cooking steps.

## Before you turn it on

Cookidoo has no public API. This calls the addresses the app calls, following the unofficial [cookidoo-api](https://github.com/miaucl/cookidoo-api) library, and signs in the way the Android app does.

- Vorwerk has not approved this. Their [terms](https://cookidoo.co.uk/consent/web/documents/en-GB/latest/tos?region=IE) ask you to keep your sign-in details secret (1.1.3), not to work around technical limits (1.1.9) and not to download content by means they do not provide (1.3.6). Searching without signing in is not tied to your account. For the account features, they can block an account, temporarily or for good (2.4.2, 4.2).
- It can stop working whenever Cookidoo changes something.
- Your password is stored as an encrypted Cloudflare secret, and the sign-in tokens in the `cookidoo-mcp` D1 database.

## Set it up (works on a phone, in the browser)

1. In [Cloudflare](https://dash.cloudflare.com), open **Workers & Pages** > **Create application** > **GitHub** and pick `meal-planner`. Name the Worker `cookidoo-mcp`, set **Root directory** to `cookidoo-mcp`, and keep the default deploy command.
2. In the new Worker, open **Settings** > **Variables and Secrets** and add a **Secret** called `CONNECTOR_KEY`: a random password of at least 24 characters, from your password manager.
   - Only if you want the account features: add two more secrets, `COOKIDOO_EMAIL` and `COOKIDOO_PASSWORD`.
3. In Claude, add a custom connector named Cookidoo with the address `https://cookidoo-mcp.<your-subdomain>.workers.dev/mcp`. Choose **API key**, sent as **Authorization: Bearer**, and paste the same `CONNECTOR_KEY`.
4. Ask Claude: "Search Cookidoo for leek soup."

The settings assume a UK account. For another country, change the three `vars` in `wrangler.jsonc`.

To switch it off, delete the Worker, or delete the `CONNECTOR_KEY` secret.

## Develop

    npm install
    npm run check
    npm test

The tests run against a stand-in, not the real Cookidoo.
