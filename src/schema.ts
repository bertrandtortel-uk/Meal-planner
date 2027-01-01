// The database sets itself up: Cloudflare's build token cannot run migrations.

// Each entry is one schema version. Append new entries; never edit one that has been deployed.
const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE login_failures (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
    `CREATE INDEX login_failures_ip ON login_failures (ip, at)`,
    // At most one key: creating a new one replaces the old one. Only its hash is stored.
    `CREATE TABLE claude_key (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE TABLE recipes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      url TEXT NOT NULL DEFAULT '',
      servings INTEGER,
      minutes INTEGER,
      kcal INTEGER,
      protein REAL,
      ingredients TEXT NOT NULL DEFAULT '',
      method TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL CHECK (source IN ('app', 'claude'))
    )`,
    `CREATE TABLE planned_meals (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      meal TEXT NOT NULL,
      title TEXT NOT NULL,
      recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
      kcal INTEGER,
      protein REAL,
      ingredients TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL CHECK (source IN ('app', 'claude')),
      UNIQUE (date, meal)
    )`,
    `CREATE TABLE meal_preferences (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      preferences TEXT NOT NULL DEFAULT '',
      to_use TEXT NOT NULL DEFAULT ''
    )`,
    `INSERT INTO meal_preferences (id, preferences) VALUES (1, 'Use Cookidoo recipes whenever possible.')`,
  ],
  // Cookidoo sign-in tokens, so that it does not sign in again on every request.
  [
    `CREATE TABLE cookidoo_session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      account TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      blocked_until INTEGER NOT NULL
    )`,
  ],
  // What the user did not like after eating it.
  [
    `CREATE TABLE dislikes (
      kind TEXT NOT NULL CHECK (kind IN ('ingredient', 'recipe')),
      name TEXT NOT NULL COLLATE NOCASE,
      note TEXT NOT NULL DEFAULT '',
      dish TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (kind, name)
    )`,
  ],
  // What Cookidoo offered for each seasonal food, so that a week's picks stay the same.
  [
    `CREATE TABLE seasonal_recipes (
      week TEXT NOT NULL,
      food TEXT NOT NULL,
      recipes TEXT NOT NULL,
      PRIMARY KEY (week, food)
    )`,
  ],
  // The Plan button: what each Claude API call cost, for the monthly limit, and the daily targets it plans to.
  [
    `CREATE TABLE ai_usage (id TEXT PRIMARY KEY, month TEXT NOT NULL, cost REAL NOT NULL)`,
    `CREATE TABLE plan_targets (id INTEGER PRIMARY KEY CHECK (id = 1), kcal INTEGER, protein REAL)`,
  ],
  // What is in the fridge, freezer and cupboards, and when each place was last photographed.
  [
    `CREATE TABLE stock_items (
      id TEXT PRIMARY KEY,
      place TEXT NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      amount TEXT NOT NULL DEFAULT '',
      expires TEXT,
      photo_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE (place, name)
    )`,
    `CREATE TABLE stock_photos (place TEXT PRIMARY KEY, taken_at TEXT NOT NULL)`,
  ],
  // Where each Cookidoo recipe's photo is.
  [`CREATE TABLE cookidoo_images (id TEXT PRIMARY KEY, image TEXT NOT NULL)`],
  // What the user can cook with.
  [`CREATE TABLE kitchen (id INTEGER PRIMARY KEY CHECK (id = 1), equipment TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '')`],
  // Recipes saved to try one day.
  [`CREATE TABLE someday (recipe_id TEXT PRIMARY KEY REFERENCES recipes (id) ON DELETE CASCADE, added_at TEXT NOT NULL)`],
  // Who is being cooked for. The daily targets typed before become the first person's.
  [
    `CREATE TABLE household (id INTEGER PRIMARY KEY CHECK (id = 1), people TEXT NOT NULL)`,
    `INSERT INTO household (id, people)
     SELECT 1, json_array(json_object('name', '', 'kcal', kcal, 'protein', protein)) FROM plan_targets`,
  ],
  // Which kind of each piece of equipment.
  [`ALTER TABLE kitchen ADD COLUMN types TEXT NOT NULL DEFAULT '{}'`],
];

let ready: Promise<void> | undefined;
/** Brings the database up to date. Runs once per Worker instance. */
export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= migrate(db).catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

async function currentVersion(db: D1Database): Promise<number> {
  await db.prepare("CREATE TABLE IF NOT EXISTS schema_versions (version INTEGER PRIMARY KEY)").run();
  return (await db.prepare("SELECT MAX(version) AS v FROM schema_versions").first<number>("v")) ?? 0;
}

async function migrate(db: D1Database): Promise<void> {
  for (let version = (await currentVersion(db)) + 1; version <= MIGRATIONS.length; version++) {
    try {
      // A batch is one transaction. The version row goes first, so if two instances
      // race, the loser fails on the primary key and changes nothing.
      await db.batch([
        db.prepare("INSERT INTO schema_versions (version) VALUES (?)").bind(version),
        ...MIGRATIONS[version - 1]!.map((sql) => db.prepare(sql)),
      ]);
    } catch (error) {
      if ((await currentVersion(db)) < version) throw error;
    }
  }
}
