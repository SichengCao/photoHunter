import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { openaiTransport } from "./openai-transport";
import type { AiProvider } from "./service";
import { anthropicTransport, type StructuredTransport } from "./transport";

/** Builds the SDK client for a provider. Kept free of `server-only` so scripts can use it. */
export function transportFor(provider: AiProvider, apiKey: string): StructuredTransport {
  return provider === "openai"
    ? openaiTransport(new OpenAI({ apiKey }))
    : anthropicTransport(new Anthropic({ apiKey }));
}
