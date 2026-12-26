import { z } from "zod";

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

export const id = z.guid("The id is not valid.");
export const date = z.string().refine(isDate, "Use a real date as YYYY-MM-DD.");
export const name = z.string().trim().min(1, "Enter a name.").max(80, "Keep the name under 80 characters.");
export const note = z.string().trim().max(500, "Keep the note under 500 characters.").default("");

/** Something the user can put right, with a message written for them. */
export class UserError extends Error {}

/** Returns the clean value, or throws a UserError about the first problem. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  const field = issue.path.filter((part) => typeof part === "string").at(-1);
  throw new UserError(field ? `${field}: ${issue.message}` : issue.message);
}
