import "server-only";
import { requireAiKey, serverEnv } from "@/env";
import { transportFor } from "./providers";
import { createAiService, type AiService } from "./service";

let service: AiService | undefined;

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
