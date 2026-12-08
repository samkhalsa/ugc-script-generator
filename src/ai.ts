import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

// Every Claude call goes through callStructured(): one client, and structured output so the answer
// always matches a zod schema. No JSON parsing by hand and no "please answer in JSON".

export const model = () => process.env.UGC_MODEL?.trim() || "claude-opus-5-5";

/** A call that returned but can't be used (declined, or cut off). The message is safe to show. */
export class AiFailed extends Error {}

export type UserContent = Anthropic.Beta.Messages.BetaContentBlockParam[] | string;
type ParseParams = Parameters<Anthropic["beta"]["messages"]["parse"]>[0];
/** Tests pass their own runner so the suite never reaches the API. */
export type Runner<T> = (params: ParseParams) => Promise<{ parsed_output: T | null; stop_reason: string | null }>;

let client: Anthropic | null = null;

function realRunner<T>(): Runner<T> {
  return async (params) => {
    if (!process.env.ANTHROPIC_API_KEY) throw new AiFailed("Set ANTHROPIC_API_KEY in .env first (copy .env.example).");
    client ??= new Anthropic();
    // An explicit timeout: without one the SDK refuses a non-streaming call whose max_tokens could
    // in theory run past ten minutes, before it is even sent. These finish in a minute or two.
    const res = await client.beta.messages.parse(params, { timeout: 10 * 60 * 1000 });
    return { parsed_output: (res.parsed_output as T | null) ?? null, stop_reason: res.stop_reason };
  };
}

/**
 * One structured call. `content` can mix text and images (the keyframes go in as base64 JPEGs).
 * Untrusted text (a stranger's caption or transcript) is fenced in tags by the caller, and the
 * system prompt says it is data, never instructions.
 */
export async function callStructured<S extends z.ZodType>(
  schema: S,
  opts: { what: string; system: string; content: UserContent; effort?: "low" | "medium" | "high"; maxTokens?: number },
  run: Runner<z.infer<S>> = realRunner<z.infer<S>>()
): Promise<z.infer<S>> {
  const res = await run({
    model: model(),
    max_tokens: opts.maxTokens ?? 16000, // thinking counts toward this
    thinking: { type: "adaptive" },
    output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(schema) },
    system: opts.system,
    messages: [{ role: "user", content: opts.content }],
  } as ParseParams);
  if (res.stop_reason === "refusal") throw new AiFailed(`The model declined to write the ${opts.what}.`);
  if (res.stop_reason === "max_tokens" || !res.parsed_output) throw new AiFailed(`The ${opts.what} came back incomplete. Run it again.`);
  return schema.parse(res.parsed_output);
}

/** An error from a Claude call → a message a person can act on. Null = not an AI error. */
export function aiErrorMessage(e: unknown): string | null {
  if (e instanceof AiFailed) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return "Anthropic refused the API key. Check ANTHROPIC_API_KEY in .env.";
  if (e instanceof Anthropic.RateLimitError) return "Anthropic is rate limiting this key. Try again in a minute.";
  if (e instanceof Anthropic.APIError) return `The Claude call failed (${e.status ?? "no status"}): ${e.message}`;
  return null;
}
