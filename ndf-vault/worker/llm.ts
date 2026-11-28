/**
 * The AIs the server can ask to read a request, or the whole room.
 *
 * Two are offered. Cloudflare's own (Workers AI) runs next to the server and
 * has a free daily allowance; Claude, through Anthropic's API, needs a key
 * and is billed by use. Both are asked for the same thing and both answers
 * go through the same checks in `src/server/analysis.ts`.
 */
import Anthropic from "@anthropic-ai/sdk";
import { looseJson, type Llm } from "../src/server/core";

/** The part of Cloudflare's AI binding used here. */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export const WORKERS_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

export function workersAiLlm(ai: AiBinding, model = WORKERS_AI_MODEL): Llm {
  return {
    name: `Workers AI (${model.split("/").pop()})`,
    interactive: false,
    async json(prompt, { maxTokens, schema }) {
      const result = (await ai.run(model, {
        messages: [
          { role: "system", content: "You answer with one JSON object and nothing else." },
          { role: "user", content: prompt },
        ],
        max_tokens: maxTokens,
        response_format: { type: "json_schema", json_schema: schema },
      })) as { response?: unknown };
      // With a schema the answer may already be an object; without support for one it is text to read.
      if (result?.response && typeof result.response === "object") return result.response;
      if (typeof result?.response !== "string") throw new Error("the model gave no answer");
      return looseJson(result.response);
    },
  };
}

export const CLAUDE_MODEL = "claude-opus-5-5";

/** `client` is only passed by the tests. */
export function claudeLlm(apiKey: string, model = CLAUDE_MODEL, client: Anthropic = new Anthropic({ apiKey })): Llm {
  return {
    name: `Claude (${model})`,
    interactive: false,
    async json(prompt, { maxTokens, schema }) {
      const response = await client.beta.messages.create({
        model,
        // Room for the model's own reasoning as well as the answer.
        max_tokens: maxTokens + 4000,
        // If the model declines, the request is tried once more on the fallback Anthropic names for it.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // Reading one request is a small task: little effort is the right amount. The answer is held to the schema.
        output_config: { effort: "low", format: { type: "json_schema", schema } },
        messages: [{ role: "user", content: prompt }],
      });
      if (response.stop_reason === "refusal") throw new Error("the model declined to answer");
      if (response.stop_reason === "max_tokens") throw new Error("the answer was cut short");
      const text = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      if (!text.trim()) throw new Error("the model gave no answer");
      return looseJson(text);
    },
  };
}
