// Calls the Claude API, and keeps the app's own monthly spending limit.
// Off unless the Worker has an ANTHROPIC_API_KEY secret. The key is never stored or logged by the app.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { UserError } from "./validate";

export type AiEnv = {
  DB: D1Database;
  ANTHROPIC_API_KEY?: string;
  /** Only the tests change this. */
  ANTHROPIC_BASE_URL?: string;
  AI_MODEL: string;
  AI_MONTHLY_LIMIT_USD: string;
};

/** US dollars per million tokens, input then output. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-6": [4, 20],
  "claude-sonnet-5-6": [2, 10],
  "claude-haiku-5-5": [0.5, 2.5],
};
/** A model not listed, such as one that stepped in after a refusal, is counted high rather than low. */
const price = (model: string) => PRICES[model] ?? [5, 25];
const dollars = (model: string, input: number, output: number) =>
  (input * price(model)[0] + output * price(model)[1]) / 1_000_000;

const month = () => new Date().toISOString().slice(0, 7);

export async function aiStatus(env: AiEnv): Promise<{ ready: boolean; model: string; spent: number; limit: number }> {
  const spent = await env.DB.prepare("SELECT coalesce(sum(cost), 0) AS total FROM ai_usage WHERE month = ?")
    .bind(month())
    .first<number>("total");
  return {
    ready: Boolean(env.ANTHROPIC_API_KEY),
    model: env.AI_MODEL,
    spent: spent ?? 0,
    limit: Number(env.AI_MONTHLY_LIMIT_USD) || 0,
  };
}

type Ask<T extends z.ZodType> = {
  system: string;
  prompt: string;
  /** JPEG files in base64, shown before the prompt. */
  photos?: string[];
  /** The shape of the answer. */
  schema: T;
  maxTokens: number;
  effort: "low" | "medium" | "high";
};

/**
 * One question to Claude, answered in the given shape. Before asking, it sets aside the most the call could cost,
 * so the month's total cannot pass the limit. Failures are UserErrors, written for the user.
 */
export async function askClaude<T extends z.ZodType>(env: AiEnv, ask: Ask<T>): Promise<{ answer: z.output<T>; cost: number }> {
  if (!env.ANTHROPIC_API_KEY) throw new UserError("Add your Claude API key first: see Settings.");
  const model = env.AI_MODEL;
  const limit = Number(env.AI_MONTHLY_LIMIT_USD) || 0;
  // Three characters a token overstates the input, as it should here. So does 5,000 tokens for one of the app's small photos.
  const photos = ask.photos ?? [];
  const most = dollars(model, (ask.system.length + ask.prompt.length) / 3 + photos.length * 5000, ask.maxTokens);
  const id = crypto.randomUUID();
  const reserved = await env.DB.prepare(
    `INSERT INTO ai_usage (id, month, cost) SELECT ?1, ?2, ?3
     WHERE (SELECT coalesce(sum(cost), 0) FROM ai_usage WHERE month = ?2) + ?3 <= ?4`,
  )
    .bind(id, month(), most, limit)
    .run();
  if (!reserved.meta.changes) {
    throw new UserError(`This would go over this month's limit of $${limit.toFixed(2)} for the Claude API.`);
  }

  const client = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    baseURL: env.ANTHROPIC_BASE_URL,
    // A Worker may only make so many requests, and a person is waiting.
    maxRetries: 1,
    timeout: 180_000,
  });
  const format = betaZodOutputFormat(ask.schema);
  let response;
  try {
    response = await client.beta.messages.create({
      model,
      max_tokens: ask.maxTokens,
      system: ask.system,
      messages: [
        {
          role: "user",
          content: photos.length
            ? [
                ...photos.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
                { type: "text" as const, text: ask.prompt },
              ]
            : ask.prompt,
        },
      ],
      output_config: { effort: ask.effort, format: { type: format.type, schema: format.schema } },
      // If the model declines, another one answers in the same request.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  } catch (error) {
    // A request the API turned down is not billed. One that got no answer might be, so it stays counted.
    if (error instanceof Anthropic.APIError && error.status) {
      await env.DB.prepare("DELETE FROM ai_usage WHERE id = ?").bind(id).run();
    }
    throw explain(error);
  }

  const attempts = response.usage.iterations?.length ? response.usage.iterations : [{ ...response.usage, model }];
  const cost = attempts.reduce(
    (sum, a) =>
      sum +
      dollars(
        ("model" in a && a.model) || model,
        a.input_tokens + (a.cache_creation_input_tokens ?? 0) * 1.25 + (a.cache_read_input_tokens ?? 0) * 0.1,
        a.output_tokens,
      ),
    0,
  );
  await env.DB.prepare("UPDATE ai_usage SET cost = ? WHERE id = ?").bind(cost, id).run();

  if (response.stop_reason === "refusal") throw new UserError(photos.length ? "Claude declined to read that photo." : "Claude declined to answer that. Check your preferences text.");
  if (response.stop_reason === "max_tokens") throw new UserError(photos.length ? "There was too much to list. Send fewer photos." : "The answer was too long. Plan fewer meals at once.");
  const text = response.content.findLast((block) => block.type === "text")?.text;
  try {
    if (response.stop_reason !== "end_turn" || !text) throw new Error(`stopped: ${response.stop_reason}`);
    return { answer: format.parse(text), cost };
  } catch (error) {
    console.error("Claude's answer could not be read", error);
    throw new UserError("Claude's answer could not be read. Please try again.");
  }
}

function explain(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new UserError("The Claude API refused your key. Check the ANTHROPIC_API_KEY secret in Cloudflare.");
  }
  if (!(error instanceof Anthropic.APIError)) return error;
  console.error("Claude API", error.status, error.message);
  if (/credit balance/i.test(error.message)) return new UserError("Your Claude API account has no credit left.");
  if (error.status === 429 || (error.status ?? 500) >= 500) {
    return new UserError("Claude is busy or did not answer. Please try again in a minute.");
  }
  return new UserError(`The Claude API refused the request (status ${error.status}).`);
}
