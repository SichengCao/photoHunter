import { describe, expect, it } from "vitest";
import * as z from "zod";
import type { AiCallRecord } from "@/modules/ai/logger";
import { callStructured, MIN_RETRY_BUDGET_MS } from "@/modules/ai/structured";
import {
  TransportError,
  type StructuredRequest,
  type StructuredTransport,
  type TransportResponse,
} from "@/modules/ai/transport";

const Schema = z.object({ answer: z.number() });

const res = (over: Partial<TransportResponse> = {}): TransportResponse => ({
  stopReason: "end_turn",
  text: '{"answer": 1}',
  servedModel: "gpt-6.1-sol",
  requestId: "r",
  usage: { inputTokens: 900, outputTokens: 1200, reasoningTokens: 1000, cacheReadTokens: 100, cacheWriteTokens: 0 },
  ...over,
});

/** A fake clock that advances by each step's simulated latency. */
function harness(
  steps: { latencyMs: number; result: TransportResponse | Error }[],
  opts: { deadlineMs?: number; timeoutMs?: number } = {},
) {
  let clock = 0;
  const seen: StructuredRequest[] = [];
  const records: AiCallRecord[] = [];
  let i = 0;
  const transport: StructuredTransport = {
    async send(req) {
      seen.push(req);
      const step = steps[Math.min(i++, steps.length - 1)];
      clock += step.latencyMs;
      if (step.result instanceof Error) throw step.result;
      return step.result;
    },
  };
  const run = () =>
    callStructured(
      {
        operation: "plan_shots",
        model: "gpt-6.1-sol",
        promptVersion: "t",
        system: "s",
        user: "u",
        schema: Schema,
        maxTokens: 8_000,
        effort: "medium",
        timeoutMs: opts.timeoutMs ?? 90_000,
        deadlineMs: opts.deadlineMs ?? 110_000,
      },
      { transport, logger: { log: async (r) => void records.push(r) }, now: () => clock },
    );
  return { run, seen, records, clock: () => clock };
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: { code?: string }) => e.code ?? String(e),
  );

describe("AI call reliability", () => {
  it("retries a cut-off answer once at lower reasoning effort and records both attempts", async () => {
    const h = harness([
      {
        latencyMs: 55_000,
        result: res({
          stopReason: "max_tokens",
          text: '{"ans',
          usage: {
            inputTokens: 900,
            outputTokens: 8_000,
            reasoningTokens: 7_900,
            cacheReadTokens: 100,
            cacheWriteTokens: 0,
          },
        }),
      },
      { latencyMs: 12_000, result: res() },
    ]);
    await expect(h.run()).resolves.toEqual({ answer: 1 });
    expect(h.seen.map((r) => r.effort)).toEqual(["medium", "low"]);
    expect(h.records.map((r) => r.status)).toEqual(["max_tokens", "ok"]);
    expect(h.records[0]).toMatchObject({ reasoningTokens: 7_900, latencyMs: 55_000 });
    expect(h.records[0].errorMessage).toMatch(/cut off at 8000 tokens.*retrying at effort low/);
    expect(h.records[0].estimatedCostUsd).toBeGreaterThan(0.08); // the wasted attempt is still costed
  });

  it("does not start a retry when the overall deadline leaves too little time", async () => {
    const h = harness([{ latencyMs: 110_000 - MIN_RETRY_BUDGET_MS + 1, result: res({ stopReason: "max_tokens" }) }]);
    expect(await codeOf(h.run())).toBe("ai_invalid_output");
    expect(h.seen).toHaveLength(1);
    expect(h.records[0].errorMessage).not.toMatch(/retrying/);
  });

  it("bounds each attempt by the remaining overall budget", async () => {
    const h = harness(
      [
        { latencyMs: 80_000, result: res({ text: "not json" }) },
        { latencyMs: 5_000, result: res() },
      ],
      { deadlineMs: 100_000, timeoutMs: 90_000 },
    );
    await h.run();
    expect(h.seen[0].timeoutMs).toBe(90_000);
    expect(h.seen[1].timeoutMs).toBe(20_000); // 100 s budget − 80 s already spent
  });

  it("retries transient API errors once but never timeouts, refusals or an empty balance", async () => {
    const transient = harness([
      { latencyMs: 1_000, result: new TransportError("api_error", "overloaded", 503, "r1") },
      { latencyMs: 1_000, result: res() },
    ]);
    await expect(transient.run()).resolves.toEqual({ answer: 1 });
    expect(transient.records[0]).toMatchObject({ status: "error" });
    expect(transient.records[0].errorMessage).toMatch(/api_error 503 \(retrying\)/);

    const timeout = harness([{ latencyMs: 90_000, result: new TransportError("timeout", "timed out") }]);
    expect(await codeOf(timeout.run())).toBe("ai_timeout");
    expect(timeout.seen).toHaveLength(1);
    expect(timeout.records[0]).toMatchObject({ status: "timeout", latencyMs: 90_000 });

    const refusal = harness([{ latencyMs: 1_000, result: res({ stopReason: "refusal" }) }]);
    expect(await codeOf(refusal.run())).toBe("ai_refusal");
    expect(refusal.seen).toHaveLength(1);

    const broke = harness([
      { latencyMs: 500, result: new TransportError("api_error", "no credits", 429, null, "insufficient_quota") },
    ]);
    expect(await codeOf(broke.run())).toBe("not_configured");
    expect(broke.seen).toHaveLength(1);
  });

  it("makes at most two attempts in total", async () => {
    const h = harness([
      { latencyMs: 1_000, result: res({ text: "{}" }) },
      { latencyMs: 1_000, result: res({ text: "{}" }) },
      { latencyMs: 1_000, result: res() },
    ]);
    expect(await codeOf(h.run())).toBe("ai_invalid_output");
    expect(h.seen).toHaveLength(2);
  });
});
