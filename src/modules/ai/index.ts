import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { requireAiKey, serverEnv } from "@/env";
import { openaiTransport } from "./openai-transport";
import { createAiService, type AiProvider, type AiService } from "./service";
import { anthropicTransport, type StructuredTransport } from "./transport";

let service: AiService | undefined;

export function transportFor(provider: AiProvider, apiKey: string): StructuredTransport {
  return provider === "openai"
    ? openaiTransport(new OpenAI({ apiKey }))
    : anthropicTransport(new Anthropic({ apiKey }));
}

/** The configured provider (AI_PROVIDER, default openai) behind the single internal AI interface. */
export function getAiService(): AiService {
  if (!service) {
    const env = serverEnv();
    service = createAiService(transportFor(env.AI_PROVIDER, requireAiKey(env)), {
      timeoutMs: env.AI_TIMEOUT_MS,
      provider: env.AI_PROVIDER,
    });
  }
  return service;
}
