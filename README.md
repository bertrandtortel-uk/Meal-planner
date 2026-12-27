# Meal Planner

A personal weekly meal planner: one Cloudflare Worker (`src/`), a phone web app (`public/`) and a D1 database. Claude does the planning in chat through the app's MCP server.

## Screens

- **Week:** each day's meals, with a button for each empty one, and what to plan around.
- **Didn't like:** after eating, mark the dish or a vegetable, fruit or spice in it. Claude avoids them when it plans.
- **Recipes:** search, filters (Cookidoo, quick, high protein), ingredients and a link to the recipe.
- **Settings:** the key that connects Claude.

## In season

"In season this week" on the Week tab, and the connector's `get_seasonal_picks` tool, offer a few Cookidoo recipes built on vegetables and fruit that are in season in the UK. The list by month is in `src/seasonal.ts`. The picks change each Monday and use no paid API.

## Tesco search

The connector's `search_tesco_products` tool looks up products, prices and offers on Tesco UK through [Basketeer](https://github.com/tobyandrews1985/basketeer) (unofficial, MIT). It uses no Tesco sign-in, so it cannot touch a basket, a slot or a payment.

## Cookidoo

The connector can search Cookidoo (also by ingredient) and read ingredients, servings, time, kcal and protein, with no Cookidoo sign-in. It is unofficial: Cookidoo has no public API, [their terms](https://cookidoo.co.uk/consent/web/documents/en-GB/latest/tos?region=IE) do not allow fetching content this way, and it can stop working when they change something.

To add your saved lists, My Week and the Cookidoo shopping list, add the Worker secrets `COOKIDOO_EMAIL` and `COOKIDOO_PASSWORD`. Those tools have not been tried on a real account, and Vorwerk could block the account for it.

## Run it locally

    npm install
    cp .dev.vars.example .dev.vars   # then choose a passphrase
    npm run dev

`npm run check` checks types and `npm test` runs the API tests.

## First deployment

1. The D1 database `meal-planner` already exists; its ID is in `wrangler.jsonc`. The Worker creates its own tables.
2. In Cloudflare, open **Workers & Pages** > **Create application** > **GitHub** and pick this repository. Keep the Worker name `meal-planner` and the default deploy command.
3. In the Worker's **Settings** > **Variables and Secrets**, add a **Secret** called `APP_PASSPHRASE` with at least 12 characters.
4. Open the `workers.dev` address on your phone, sign in, and add it to your home screen.

## Connect Claude

1. In the app, open **Settings** and select **Create key**. The key is shown once, and only its hash is stored.
2. In Claude, add a custom connector with the server address from that screen. Sign in with **API key**, sent as **Authorization: Bearer**.

Claude reads your goal and calorie targets from the Fit Feeder connector, so connect both.

Icons in `public/icons.svg` are from [Lucide](https://lucide.dev), with their licence in the file.
