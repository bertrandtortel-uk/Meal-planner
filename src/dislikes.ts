// What the user did not like after eating it: a food (vegetable, fruit, spice...) or a whole dish.
import { z } from "zod";
import { name, note } from "./validate";

export const DISLIKE_KINDS = ["ingredient", "recipe"] as const;

export const dislikeInput = z.object({
  kind: z.enum(DISLIKE_KINDS),
  name,
  note,
  /** The dish it was eaten in, for an ingredient. */
  dish: z.string().trim().max(80, "Keep the dish under 80 characters.").default(""),
});

export type Dislike = z.output<typeof dislikeInput>;

export async function listDislikes(db: D1Database): Promise<Dislike[]> {
  const { results } = await db
    .prepare("SELECT kind, name, note, dish FROM dislikes ORDER BY kind, name COLLATE NOCASE")
    .all<Dislike>();
  return results;
}

/** Saying it again keeps one entry. A blank note or dish does not wipe what was there. */
export async function saveDislikes(db: D1Database, dislikes: Dislike[]): Promise<void> {
  await db.batch(
    dislikes.map((d) =>
      db
        .prepare(
          `INSERT INTO dislikes (kind, name, note, dish) VALUES (?, ?, ?, ?)
           ON CONFLICT (kind, name) DO UPDATE SET
             note = coalesce(nullif(excluded.note, ''), dislikes.note),
             dish = coalesce(nullif(excluded.dish, ''), dislikes.dish)`,
        )
        .bind(d.kind, d.name, d.note, d.dish),
    ),
  );
}

export async function deleteDislike(db: D1Database, kind: string, dislikedName: string): Promise<void> {
  await db.prepare("DELETE FROM dislikes WHERE kind = ? AND name = ?").bind(kind, dislikedName).run();
}

/** Whether the food is named in the text, as a whole word, singular or plural. */
export function mentions(text: string, food: string): boolean {
  const lower = food.toLowerCase();
  // "cherry" and "cherries" match each other, as do "tomato" and "tomatoes".
  const soft = /(ies|y)$/.test(lower);
  const stem = soft ? lower.replace(/(ies|y)$/, "") : lower.replace(/(?<=o)es$|s$/, "");
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ending = soft ? "(y|ies)" : "(es|s)?";
  return new RegExp(`(?<![\\p{L}])${escaped}${ending}(?![\\p{L}])`, "iu").test(text);
}
