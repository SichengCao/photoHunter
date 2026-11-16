import type * as z from "zod";
import { AppError } from "@/lib/errors";
import type { AiCallRecord, AiCallStatus, AiLogger, AiOperation } from "./logger";
import { estimateCostUsd } from "./pricing";
import { TransportError, type Effort, type StructuredTransport, type TransportResponse } from "./transport";

export interface StructuredCall<S extends z.ZodType> {
  operation: AiOperation;
  model: string;
  promptVersion: string;
  system: string;
  user: string;
  schema: S;
  maxTokens: number;
  effort: Effort;
  timeoutMs: number;
  /** Attempts when the output fails schema validation. Timeouts and API errors are not retried here. */
  maxAttempts?: number;
  taskId?: string | null;
}

export interface CallDeps {
  transport: StructuredTransport;
  logger: AiLogger;
  now?: () => number;
}

const truncate = (s: string, n = 500) => (s.length > n ? `${s.slice(0, n)}…` : s);

export async function callStructured<S extends z.ZodType>(
  call: StructuredCall<S>,
  deps: CallDeps,
): Promise<z.infer<S>> {
  const now = deps.now ?? Date.now;
  const maxAttempts = call.maxAttempts ?? 2;

  for (let attempt = 1; ; attempt++) {
    const started = now();
    const base = {
      operation: call.operation,
      model: call.model,
      promptVersion: call.promptVersion,
      attempt,
      taskId: call.taskId ?? null,
    };

    let res: TransportResponse;
    try {
      res = await deps.transport.send(call);
    } catch (e) {
      const latencyMs = now() - started;
      if (e instanceof TransportError) {
        const status: AiCallStatus = e.kind === "timeout" ? "timeout" : "error";
        await safeLog(deps.logger, emptyUsage(base, status, latencyMs, e.requestId, e.message));
        // An empty balance or a bad key will not fix itself on retry; say so plainly.
        if (e.code === "insufficient_quota") {
          throw new AppError(
            "not_configured",
            "The AI account has no credits left. Add billing credits with the provider.",
          );
        }
        if (e.status === 401) throw new AppError("not_configured", "The AI provider rejected the API key.");
        if (e.kind === "timeout")
          throw new AppError("ai_timeout", "The AI service took too long to respond. Please try again.");
        throw new AppError("ai_error", "The AI service is unavailable. Please try again.", { status: e.status });
      }
      await safeLog(deps.logger, emptyUsage(base, "error", latencyMs, null, String(e)));
      throw e;
    }

    const latencyMs = now() - started;
    const record = (status: AiCallStatus, errorMessage: string | null): AiCallRecord => ({
      ...base,
      servedModel: res.servedModel,
      status,
      stopReason: res.stopReason,
      ...res.usage,
      estimatedCostUsd: estimateCostUsd(res.servedModel, res.usage),
      latencyMs,
      requestId: res.requestId,
      errorMessage,
    });

    if (res.stopReason === "refusal") {
      await safeLog(deps.logger, record("refusal", null));
      throw new AppError("ai_refusal", "The AI declined this request.");
    }
    if (res.stopReason === "max_tokens") {
      await safeLog(deps.logger, record("max_tokens", null));
      throw new AppError("ai_invalid_output", "The AI response was cut off. Please try a shorter request.");
    }

    let parsed: z.infer<S>;
    try {
      parsed = call.schema.parse(JSON.parse(res.text));
    } catch (e) {
      await safeLog(deps.logger, record("invalid_output", truncate(String(e))));
      if (attempt < maxAttempts) continue;
      throw new AppError("ai_invalid_output", "The AI returned an incomplete plan. Please try again.");
    }

    await safeLog(deps.logger, record("ok", null));
    return parsed;
  }
}

function emptyUsage(
  base: Pick<AiCallRecord, "operation" | "model" | "promptVersion" | "attempt" | "taskId">,
  status: AiCallStatus,
  latencyMs: number,
  requestId: string | null,
  errorMessage: string,
): AiCallRecord {
  return {
    ...base,
    servedModel: null,
    status,
    stopReason: null,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    estimatedCostUsd: null,
    latencyMs,
    requestId,
    errorMessage: truncate(errorMessage),
  };
}

/** Logging must never break the user's request. */
async function safeLog(logger: AiLogger, record: AiCallRecord) {
  try {
    await logger.log(record);
  } catch (e) {
    console.error("ai_call log failed", e);
  }
}
