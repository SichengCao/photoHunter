// The only file that talks to the Anthropic SDK. Everything above it works with
// StructuredTransport, so tests can swap in a fake and a future provider only needs
// another implementation of this interface.
import Anthropic, {
  APIConnectionTimeoutError,
  APIConnectionError,
  APIError,
  APIUserAbortError,
} from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type * as z from "zod";

export type Effort = "low" | "medium" | "high";

export interface StructuredRequest {
  model: string;
  system: string;
  user: string;
  schema: z.ZodType;
  maxTokens: number;
  effort: Effort;
  timeoutMs: number;
}

export interface TransportResponse {
  stopReason: string | null;
  /** Concatenated text blocks; the JSON document when stopReason is end_turn. */
  text: string;
  servedModel: string;
  requestId: string | null;
  usage: {
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number | null;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
}

export type TransportErrorKind = "timeout" | "connection" | "api_error";

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    message: string,
    readonly status: number | null = null,
    readonly requestId: string | null = null,
    /** Provider error code, e.g. OpenAI's "insufficient_quota". */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "TransportError";
  }
}

export interface StructuredTransport {
  send(req: StructuredRequest): Promise<TransportResponse>;
}

// Server-side fallback re-runs a policy-declined request on another model inside the same
// call. Claude Sonnet 5.5 accepts only the "default" form, on the Claude API.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function anthropicTransport(client: Anthropic): StructuredTransport {
  return {
    async send(req) {
      try {
        const { data: msg, request_id } = await client.beta.messages
          .create(
            {
              model: req.model,
              max_tokens: req.maxTokens,
              // Cached when the prefix is long enough; silently uncached otherwise.
              system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
              messages: [{ role: "user", content: req.user }],
              output_config: { format: zodOutputFormat(req.schema), effort: req.effort },
              betas: [FALLBACK_BETA],
              fallbacks: "default",
            },
            // Retries are handled (and bounded by the overall deadline) in callStructured.
            { timeout: req.timeoutMs, maxRetries: 0 },
          )
          .withResponse();

        const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        return {
          stopReason: msg.stop_reason ?? null,
          text,
          servedModel: msg.model,
          requestId: request_id ?? null,
          usage: {
            inputTokens: msg.usage.input_tokens ?? 0,
            outputTokens: msg.usage.output_tokens ?? 0,
            reasoningTokens: null,
            cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
            cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
          },
        };
      } catch (e) {
        // Subclasses first: a timeout is also a connection error, which is also an APIError.
        if (e instanceof APIConnectionTimeoutError || e instanceof APIUserAbortError)
          throw new TransportError("timeout", "Claude request timed out");
        if (e instanceof APIConnectionError) throw new TransportError("connection", e.message);
        if (e instanceof APIError)
          throw new TransportError("api_error", e.message, e.status ?? null, e.requestID ?? null);
        throw e;
      }
    },
  };
}
