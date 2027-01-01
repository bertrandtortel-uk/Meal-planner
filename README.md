# Meal Planner

A personal weekly meal planner: one Cloudflare Worker (`src/`), a phone web app (`public/`) and a D1 database. Claude does the planning in chat through the app's MCP server, or from the app's own **Plan** button, which calls the Claude API.

## Screens

- **Recipes** (the first screen): quick filters and search; the **one day** list's dishes that are a good idea now; the vegetables in season with a couple of recipes for each, from the app's own simple ones (`src/house-recipes.ts`), yours and Cookidoo's; and everything saved.
- **One day:** recipes to try some time. They come back up when in season or using what is in stock, and the planner is told about them.
- **Photos:** a Cookidoo recipe shows its own. Any other dish shows that of a similar Cookidoo recipe: picked by eye for the app's own recipes (`src/house-photos.ts`), and found by the dish's name for the rest.
- **On every dish:** a photo, the equipment, the total time with preparation, and a rough healthiness mark (worked out in `public/dish.js` from vegetables, protein, calories and rich ingredients).
- **Week:** each day's meals, this week or next, who you are cooking for, with the Plan button and its choices for the week and for each day.
- **Shop:** a demo of the Tesco order. The dinners, delivery slot, basket and checkout are made up. Products, photos and prices come from the public Tesco search, with no sign-in, and each line picks the cheapest for what is needed, offers included: see [src/shop.ts](src/shop.ts).
- **Stock:** what is in the fridge, freezer and cupboards, read from photos (with the Claude API key, under the same monthly limit) or typed in. Photos are not kept. Each item shows when it was last photographed or updated, and an optional use-by date that is flagged when close. The connector's `get_stock`, `save_stock` and `remove_stock` tools let Claude do the same from a chat.
- **Kitchen:** tick what you cook with (oven, Thermomix, air fryer and so on), and optionally which type of each (induction or gas hob, TM6 or TM7). The Plan button, the connector and the seasonal picks follow it. Nothing ticked means a Thermomix is assumed.
- **Didn't like:** after eating, mark the dish or a vegetable, fruit or spice in it. Claude avoids them when it plans.
- **Settings:** the key that connects Claude.

## The Plan button

Saturdays and Sundays also have **Baking** and **Dessert** slots. The Plan button fills them only when they are ticked under Meals to plan.

**Plan the empty meals** on the Week tab fills the week's gaps. It asks Claude what to search for, searches Cookidoo itself (so links are never made up), then asks Claude to plan from what it found. Dishes for your other equipment are Claude's own, saved as recipes with step-by-step methods. Without a Thermomix, Cookidoo is not searched.

It uses the Claude API, which is paid by use, separately from a Claude subscription. It is off until the Worker has an `ANTHROPIC_API_KEY` secret (steps are in the app under Settings). A week costs roughly 20 US cents with `claude-opus-5-6`; `claude-sonnet-5-6` is about half. The app stops before a month would pass `AI_MONTHLY_LIMIT_USD` (3). Both are set in `wrangler.jsonc`.

## Cooking for

On the Week tab, say how many you cook for and give each person a daily calorie and protein budget (typed in, because the app cannot read Fit Feeder). Everyone eats the same dishes. The first person with a budget eats one serving, and the others eat more or less in proportion, to the nearest quarter. A dish's ingredient amounts are shown for everyone's servings together, and can be stepped up or down on the day. The connector's `get_meal_plan` gives the same, and `save_people` changes it.

## In season

"In season now" on the Recipes tab, and the connector's `get_seasonal_picks` tool, offer a few Cookidoo recipes built on vegetables and fruit that are in season in the UK. The list by month is in `src/seasonal.ts`. The picks change each Monday and use no paid API.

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
