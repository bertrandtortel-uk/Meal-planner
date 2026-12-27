// What the user can cook with, so that recipes suit their kitchen and not only the Thermomix.
import { z } from "zod";
import type { CookidooEnv } from "./cookidoo/env";
import { inSeason, mondayOf, seasonalPicks } from "./seasonal";

export const EQUIPMENT = [
  "Oven",
  "Hob",
  "Thermomix",
  "Air fryer",
  "Microwave",
  "Slow cooker",
  "Pressure cooker",
  "Rice cooker",
  "Barbecue",
  "Blender",
] as const;

export const kitchenInput = z.object({
  equipment: z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length),
  /** Anything else worth knowing: a model, a size, another appliance. */
  notes: z.string().trim().max(500, "Keep the notes under 500 characters.").default(""),
});

export type Kitchen = z.output<typeof kitchenInput>;

export async function getKitchen(db: D1Database): Promise<Kitchen> {
  const row = await db.prepare("SELECT equipment, notes FROM kitchen WHERE id = 1").first<{ equipment: string; notes: string }>();
  return row ? { equipment: JSON.parse(row.equipment) as Kitchen["equipment"], notes: row.notes } : { equipment: [], notes: "" };
}

export async function saveKitchen(db: D1Database, { equipment, notes }: Kitchen): Promise<void> {
  await db
    .prepare(
      `INSERT INTO kitchen (id, equipment, notes) VALUES (1, ?, ?)
       ON CONFLICT (id) DO UPDATE SET equipment = excluded.equipment, notes = excluded.notes`,
    )
    .bind(JSON.stringify(EQUIPMENT.filter((e) => equipment.includes(e))), notes)
    .run();
}

/** Until something is ticked, the planner assumes a Thermomix, as it did before. */
export const hasThermomix = ({ equipment }: Kitchen) => !equipment.length || equipment.includes("Thermomix");

export const describeKitchen = ({ equipment, notes }: Kitchen) =>
  [equipment.join(", ") || "not recorded", notes && `Notes: ${notes}`].filter(Boolean).join("\n");

/** How to choose recipes for this kitchen, told to Claude. */
export function kitchenRules(kitchen: Kitchen): string {
  if (!kitchen.equipment.length) return "They cook with a Thermomix. Use Cookidoo recipes whenever possible.";
  const only = "Only plan dishes they can cook with the equipment they have.";
  if (!hasThermomix(kitchen)) {
    return `${only} They have no Thermomix, so do not use Cookidoo recipes, whatever their preferences say about Cookidoo.`;
  }
  return (
    `${only} Choose what suits each dish best and vary it across the week: do not default to the Thermomix. ` +
    "Use Cookidoo recipes for the dishes the Thermomix suits. A preference for Cookidoo applies to those dishes, not to every meal."
  );
}

/** The week's seasonal picks are Cookidoo recipes, so without a Thermomix only the produce is listed. */
export async function kitchenPicks(env: CookidooEnv, date: string) {
  if (hasThermomix(await getKitchen(env.DB))) return seasonalPicks(env, date);
  const week = mondayOf(date);
  const note = "No Thermomix in your kitchen, so no Cookidoo recipes are suggested. Ask Claude for ideas with this produce.";
  return { week, ...inSeason(week), picks: [], note };
}
