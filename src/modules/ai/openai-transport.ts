// OpenAI implementation of StructuredTransport (Responses API + Structured Outputs).
import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { TransportError, type StructuredTransport } from "./transport";

export function openaiTransport(client: OpenAI): StructuredTransport {
  return {
    async send(req) {
      try {
        const { data: res, request_id } = await client.responses
          .create(
            {
              model: req.model,
              instructions: req.system,
              input: req.user,
              max_output_tokens: req.maxTokens,
              reasoning: { effort: req.effort },
              text: { format: zodTextFormat(req.schema, "output") },
              store: false,
            },
            // Retries are handled (and bounded by the overall deadline) in callStructured.
            { timeout: req.timeoutMs, maxRetries: 0 },
          )
          .withResponse();

        let text = "";
        let refused = false;
        for (const item of res.output) {
          if (item.type !== "message") continue;
          for (const c of item.content) {
            if (c.type === "output_text") text += c.text;
            else if (c.type === "refusal") refused = true;
          }
        }

        // Map OpenAI's completion states onto the stop reasons callStructured understands.
        const reason = res.incomplete_details?.reason;
        const stopReason =
          refused || reason === "content_filter"
            ? "refusal"
            : reason === "max_output_tokens"
              ? "max_tokens"
              : res.status === "completed"
                ? "end_turn"
                : (res.status ?? null);

        // OpenAI counts cached tokens inside input_tokens; split them out so pricing
        // applies the cached rate (same shape as the Anthropic usage block).
        const cached = res.usage?.input_tokens_details?.cached_tokens ?? 0;
        return {
          stopReason,
          text,
          servedModel: res.model,
          requestId: request_id ?? null,
          usage: {
            inputTokens: (res.usage?.input_tokens ?? 0) - cached,
            outputTokens: res.usage?.output_tokens ?? 0,
            reasoningTokens: res.usage?.output_tokens_details?.reasoning_tokens ?? null,
            cacheReadTokens: cached,
            cacheWriteTokens: 0,
          },
        };
      } catch (e) {
        if (e instanceof APIConnectionTimeoutError || e instanceof APIUserAbortError)
          throw new TransportError("timeout", "OpenAI request timed out");
        if (e instanceof APIConnectionError) throw new TransportError("connection", e.message);
        if (e instanceof APIError)
          throw new TransportError("api_error", e.message, e.status ?? null, e.requestID ?? null, e.code ?? null);
        throw e;
      }
    },
  };
}
