// Who is being cooked for, and each one's daily calorie and protein budget.
// Everyone eats the same dishes, in portions that follow their calories.
import { z } from "zod";
import { nutrients } from "./meals";

export const MAX_PEOPLE = 8;

const person = z.object({
  name: z.string().trim().max(30, "Keep each name under 30 characters.").default(""),
  /** A day. */
  kcal: nutrients.kcal.nullable().default(null),
  protein: nutrients.protein.nullable().default(null),
});

export const peopleInput = z
  .array(person)
  .min(1, "Cook for at least one person.")
  .max(MAX_PEOPLE, `Cook for ${MAX_PEOPLE} people at most.`);

export type Person = z.output<typeof person> & {
  /** How many servings of a dish they eat. The first person with a calorie budget eats 1. */
  portion: number;
};

export async function listPeople(db: D1Database): Promise<Person[]> {
  const stored = await db.prepare("SELECT people FROM household WHERE id = 1").first<string>("people");
  const people = stored ? (JSON.parse(stored) as z.output<typeof peopleInput>) : [person.parse({})];
  const usual = people.find((p) => p.kcal)?.kcal;
  return people.map((p, i) => ({
    ...p,
    name: p.name || (i ? `Person ${i + 1}` : "You"),
    // To the nearest quarter, and within reason.
    portion: usual && p.kcal ? Math.min(2, Math.max(0.5, Math.round((p.kcal / usual) * 4) / 4)) : 1,
  }));
}

export async function savePeople(db: D1Database, people: z.output<typeof peopleInput>): Promise<void> {
  await db
    .prepare("INSERT INTO household (id, people) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET people = excluded.people")
    .bind(JSON.stringify(people))
    .run();
}

export const totalPortions = (people: Person[]) => people.reduce((sum, p) => sum + p.portion, 0);

/** For Claude, when it plans. */
export function describePeople(people: Person[]): string {
  const budget = (p: Person) =>
    [p.kcal !== null && `${p.kcal} kcal`, p.protein !== null && `${p.protein} g protein`].filter(Boolean).join(", ") ||
    "no daily budget given";
  return [
    `Cooking for ${people.length}. Daily budgets, then the servings of each dish that person eats:`,
    ...people.map((p) => `- ${p.name}: ${budget(p)}; ${p.portion} servings`),
    `In all ${totalPortions(people)} servings a meal.`,
  ].join("\n");
}
