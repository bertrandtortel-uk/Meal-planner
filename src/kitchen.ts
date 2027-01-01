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

/** The kinds of each that change what can be cooked in it. */
export const EQUIPMENT_TYPES: Record<(typeof EQUIPMENT)[number], readonly string[]> = {
  Oven: ["Fan with grill", "Fan, no grill", "Conventional (no fan) with grill", "Conventional, no grill", "Gas", "Small countertop oven"],
  Hob: ["Induction", "Gas", "Ceramic", "Electric plates", "Portable single ring"],
  Thermomix: ["TM7", "TM6", "TM5", "TM31"],
  "Air fryer": ["Single drawer", "Two drawers", "Oven style with shelves"],
  Microwave: ["Microwave only", "With grill", "Combination oven (grill and convection)"],
  "Slow cooker": ["Small (up to 3 L)", "Medium (3 to 5 L)", "Large (over 5 L)"],
  "Pressure cooker": ["Electric multi-cooker (e.g. Instant Pot)", "Stovetop"],
  "Rice cooker": ["Basic (cook and keep warm)", "Multi-function with programmes"],
  Barbecue: ["Charcoal", "Gas", "Electric"],
  Blender: ["Jug blender", "Hand (stick) blender", "Personal cup blender", "Jug and hand blender"],
};

export const kitchenInput = z.object({
  equipment: z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length),
  /** Anything else worth knowing: a model, a size, another appliance. */
  notes: z.string().trim().max(500, "Keep the notes under 500 characters.").default(""),
  /** Which kind of each, where they have said. */
  types: z.partialRecord(z.enum(EQUIPMENT), z.string()).default({})
    .refine((types) => Object.entries(types).every(([e, type]) => EQUIPMENT_TYPES[e as keyof typeof EQUIPMENT_TYPES].includes(type)), "Choose a type from the list."),
});

export type Kitchen = z.output<typeof kitchenInput>;

export async function getKitchen(db: D1Database): Promise<Kitchen> {
  const row = await db.prepare("SELECT equipment, notes, types FROM kitchen WHERE id = 1").first<{ equipment: string; notes: string; types: string }>();
  if (!row) return { equipment: [], notes: "", types: {} };
  return { equipment: JSON.parse(row.equipment) as Kitchen["equipment"], notes: row.notes, types: JSON.parse(row.types) as Kitchen["types"] };
}

export async function saveKitchen(db: D1Database, { equipment, notes, types }: Kitchen): Promise<void> {
  const owned = EQUIPMENT.filter((e) => equipment.includes(e));
  await db
    .prepare(
      `INSERT INTO kitchen (id, equipment, notes, types) VALUES (1, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET equipment = excluded.equipment, notes = excluded.notes, types = excluded.types`,
    )
    .bind(JSON.stringify(owned), notes, JSON.stringify(Object.fromEntries(owned.flatMap((e) => (types[e] ? [[e, types[e]]] : [])))))
    .run();
}

/** Each item with its type, such as "Hob (Induction)". */
export const equipmentList = ({ equipment, types }: Kitchen) => equipment.map((e) => (types[e] ? `${e} (${types[e]})` : e));

/** Until something is ticked, the planner assumes a Thermomix, as it did before. */
export const hasThermomix = ({ equipment }: Kitchen) => !equipment.length || equipment.includes("Thermomix");

export const describeKitchen = (kitchen: Kitchen) =>
  [equipmentList(kitchen).join(", ") || "not recorded", kitchen.notes && `Notes: ${kitchen.notes}`].filter(Boolean).join("\n");

/** How to choose recipes for this kitchen, told to Claude. */
export function kitchenRules(kitchen: Kitchen): string {
  if (!kitchen.equipment.length) return "They cook with a Thermomix. Use Cookidoo recipes whenever possible.";
  const only = "Only plan dishes they can cook with the equipment they have, and suit each method to the type of it where one is given.";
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
