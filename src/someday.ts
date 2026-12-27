// The "let's do it one day" list: saved recipes the user wants to try, newest first.
import { UserError } from "./validate";

export async function listSomeday(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT recipe_id AS id FROM someday ORDER BY added_at DESC, rowid DESC")
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

export async function addSomeday(db: D1Database, recipeId: string): Promise<void> {
  if (!(await db.prepare("SELECT 1 FROM recipes WHERE id = ?").bind(recipeId).first())) {
    throw new UserError("That recipe has been deleted.");
  }
  await db.prepare("INSERT OR IGNORE INTO someday (recipe_id, added_at) VALUES (?, ?)").bind(recipeId, new Date().toISOString()).run();
}

export async function removeSomeday(db: D1Database, recipeId: string): Promise<void> {
  await db.prepare("DELETE FROM someday WHERE recipe_id = ?").bind(recipeId).run();
}
