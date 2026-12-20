/**
 * The AI the demonstration can use: Claude, asked from the page through the
 * host that shows it. It is the viewer's own Claude: the first question asks
 * their permission, and nothing is asked unless a person clicked to ask.
 */
import type { Llm } from "@/server/core";

type Sample = { json: (prompt: string, options?: { modelTier?: string; cache?: boolean }) => Promise<unknown> };
type Host = { use: (name: string) => Promise<Sample | null> };

/** Resolves the AI when the page is shown somewhere that offers one; null otherwise. May take a few seconds to know. */
export async function hostLlm(): Promise<Llm | null> {
  const host = (window as unknown as { claude?: Host }).claude;
  if (!host?.use) return null;
  let sample: Sample | null = null;
  try {
    sample = await host.use("sample");
  } catch {
    return null;
  }
  if (!sample) return null;
  const ask = sample;
  return {
    name: "Claude",
    // It answers only with a person at the screen: it is never called on its own.
    interactive: true,
    // Each reading is asked afresh: a request read again after it changed must not get the old answer.
    // The prompt itself says what shape to answer in; the host reads the answer tolerantly, and the server checks every field.
    json: (prompt) => ask.json(prompt, { modelTier: "default", cache: false }),
  };
}
