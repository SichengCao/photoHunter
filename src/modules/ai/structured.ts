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
  /** Upper bound for a single attempt; each attempt also stops at the overall deadline. */
  timeoutMs: number;
  /** Overall budget for the whole call, all attempts included. Defaults to timeoutMs. */
  deadlineMs?: number;
  /** Total attempts, first one included. Defaults to 2. */
  maxAttempts?: number;
  taskId?: string | null;
}

export interface CallDeps {
  transport: StructuredTransport;
  logger: AiLogger;
  now?: () => number;
}

/** Below this much remaining budget a retry is not worth starting. */
export const MIN_RETRY_BUDGET_MS = 10_000;

const truncate = (s: string, n = 500) => (s.length > n ? `${s.slice(0, n)}…` : s);
const LOWER_EFFORT: Record<Effort, Effort> = { high: "medium", medium: "low", low: "low" };

/**
 * One structured AI call with an overall deadline and bounded retries.
 *
 * Retried (while budget remains): output that fails the schema; output cut off at the token
 * limit, retried at lower reasoning effort, because cut-offs come from runaway reasoning rather
 * than long answers; and transient API failures (429, 5xx, network). Never retried: refusals,
 * timeouts, bad keys or an empty balance. Every attempt is logged with its failure type,
 * actual latency, token usage and estimated cost.
 */
export async function callStructured<S extends z.ZodType>(
  call: StructuredCall<S>,
  deps: CallDeps,
): Promise<z.infer<S>> {
  const now = deps.now ?? Date.now;
  const maxAttempts = call.maxAttempts ?? 2;
  const startedAll = now();
  const deadline = startedAll + (call.deadlineMs ?? call.timeoutMs);
  let effort = call.effort;

  for (let attempt = 1; ; attempt++) {
    const remaining = deadline - now();
    const base = {
      operation: call.operation,
      model: call.model,
      promptVersion: call.promptVersion,
      attempt,
      taskId: call.taskId ?? null,
    };
    const canRetry = () => attempt < maxAttempts && deadline - now() >= MIN_RETRY_BUDGET_MS;

    const started = now();
    let res: TransportResponse;
    try {
      res = await deps.transport.send({
        ...call,
        effort,
        timeoutMs: Math.max(1_000, Math.min(call.timeoutMs, remaining)),
      });
    } catch (e) {
      const latencyMs = now() - started;
      if (e instanceof TransportError) {
        const status: AiCallStatus = e.kind === "timeout" ? "timeout" : "error";
        const transient = e.kind === "connection" || (e.status !== null && (e.status === 429 || e.status >= 500));
        const retry = transient && e.code !== "insufficient_quota" && canRetry();
        await safeLog(
          deps.logger,
          emptyUsage(
            base,
            status,
            latencyMs,
            e.requestId,
            `${e.kind}${e.status ? ` ${e.status}` : ""}${retry ? " (retrying)" : ""}: ${e.message}`,
          ),
        );
        if (retry) continue;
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
      const retry = canRetry();
      const next = LOWER_EFFORT[effort];
      await safeLog(
        deps.logger,
        record(
          "max_tokens",
          `output cut off at ${call.maxTokens} tokens (effort ${effort})${retry ? `; retrying at effort ${next}` : ""}`,
        ),
      );
      if (retry) {
        effort = next;
        continue;
      }
      throw new AppError("ai_invalid_output", "The AI response was cut off. Please try again.");
    }

    let parsed: z.infer<S>;
    try {
      parsed = call.schema.parse(JSON.parse(res.text));
    } catch (e) {
      const retry = canRetry();
      await safeLog(deps.logger, record("invalid_output", truncate(`${retry ? "(retrying) " : ""}${String(e)}`)));
      if (retry) continue;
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
    reasoningTokens: null,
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
