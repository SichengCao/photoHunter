export type AiOperation = "screen_request" | "interpret_request" | "plan_shots";
export type AiCallStatus = "ok" | "invalid_output" | "refusal" | "max_tokens" | "timeout" | "error";

export interface AiCallRecord {
  operation: AiOperation;
  model: string;
  servedModel: string | null;
  promptVersion: string;
  attempt: number;
  status: AiCallStatus;
  stopReason: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Part of outputTokens spent on reasoning, when the provider reports it. */
  reasoningTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  estimatedCostUsd: number | null;
  latencyMs: number;
  requestId: string | null;
  errorMessage: string | null;
  taskId: string | null;
}

export interface AiLogger {
  log(record: AiCallRecord): Promise<void>;
}

/** Holds records until the task they belong to exists, then writes them with its id. */
export class BufferingAiLogger implements AiLogger {
  readonly records: AiCallRecord[] = [];

  async log(record: AiCallRecord) {
    this.records.push(record);
  }

  async flushTo(target: AiLogger, taskId: string | null) {
    const pending = this.records.splice(0);
    for (const r of pending) await target.log({ ...r, taskId: r.taskId ?? taskId });
  }
}

/** One JSON line per call, so usage is visible in server logs even if the DB write fails. */
export function consoleLine(record: AiCallRecord) {
  console.info(JSON.stringify({ event: "ai_call", ...record }));
}
