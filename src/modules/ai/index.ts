import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { requireAnthropicKey, serverEnv } from "@/env";
import { createAiService, type AiService } from "./service";
import { anthropicTransport } from "./transport";

let service: AiService | undefined;

export function getAiService(): AiService {
  if (!service) {
    const env = serverEnv();
    const client = new Anthropic({ apiKey: requireAnthropicKey(env) });
    service = createAiService(anthropicTransport(client), { timeoutMs: env.AI_TIMEOUT_MS });
  }
  return service;
}
