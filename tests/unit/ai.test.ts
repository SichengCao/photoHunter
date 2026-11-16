import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AppError } from "@/lib/errors";
import type { AiCallRecord } from "@/modules/ai/logger";
import { estimateCostUsd } from "@/modules/ai/pricing";
import { createAiService } from "@/modules/ai/service";
import { callStructured } from "@/modules/ai/structured";
import {
  anthropicTransport,
  TransportError,
  type StructuredTransport,
  type TransportResponse,
} from "@/modules/ai/transport";
import { InterpretOutput } from "@/modules/task/spec";
import { interpretFixture } from "../fixtures";

const Schema = z.object({ answer: z.number().min(0) });

const ok = (text: string, over: Partial<TransportResponse> = {}): TransportResponse => ({
  stopReason: "end_turn",
  text,
  servedModel: "claude-sonnet-5-5",
  requestId: "req_1",
  usage: { inputTokens: 1000, outputTokens: 500, reasoningTokens: null, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ...over,
});

function harness(responses: (TransportResponse | Error)[]) {
  const records: AiCallRecord[] = [];
  let calls = 0;
  const transport: StructuredTransport = {
    async send() {
      const r = responses[Math.min(calls++, responses.length - 1)];
      if (r instanceof Error) throw r;
      return r;
    },
  };
  const run = () =>
    callStructured(
      {
        operation: "interpret_request",
        model: "claude-sonnet-5-5",
        promptVersion: "test",
        system: "s",
        user: "u",
        schema: Schema,
        maxTokens: 100,
        effort: "low",
        timeoutMs: 1000,
        deadlineMs: 120_000,
      },
      { transport, logger: { log: async (r) => void records.push(r) }, now: () => 0 },
    );
  return { run, records, calls: () => calls };
}

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof AppError ? e.code : `other:${String(e)}`;
  }
}

describe("callStructured", () => {
  it("returns parsed output and logs usage with an estimated cost", async () => {
    const h = harness([ok('{"answer": 4}')]);
    await expect(h.run()).resolves.toEqual({ answer: 4 });
    expect(h.records).toHaveLength(1);
    expect(h.records[0]).toMatchObject({
      status: "ok",
      attempt: 1,
      inputTokens: 1000,
      outputTokens: 500,
      requestId: "req_1",
    });
    expect(h.records[0].estimatedCostUsd).toBeCloseTo(0.007, 6); // 1000×$2 + 500×$10 per MTok
  });

  it("retries once when the output fails schema validation, then succeeds", async () => {
    const h = harness([ok('{"answer": -1}'), ok('{"answer": 2}')]);
    await expect(h.run()).resolves.toEqual({ answer: 2 });
    expect(h.records.map((r) => r.status)).toEqual(["invalid_output", "ok"]);
    expect(h.records[1].attempt).toBe(2);
  });

  it("gives up after two invalid outputs", async () => {
    const h = harness([ok("not json"), ok('{"wrong": true}')]);
    expect(await codeOf(h.run())).toBe("ai_invalid_output");
    expect(h.calls()).toBe(2);
    expect(h.records.every((r) => r.status === "invalid_output")).toBe(true);
  });

  it("maps a timeout to ai_timeout and logs it without retrying", async () => {
    const h = harness([new TransportError("timeout", "timed out")]);
    expect(await codeOf(h.run())).toBe("ai_timeout");
    expect(h.calls()).toBe(1);
    expect(h.records[0]).toMatchObject({ status: "timeout", inputTokens: null, estimatedCostUsd: null });
  });

  it("maps refusals, truncation and API errors", async () => {
    expect(await codeOf(harness([ok("", { stopReason: "refusal" })]).run())).toBe("ai_refusal");
    expect(await codeOf(harness([ok('{"ans', { stopReason: "max_tokens" })]).run())).toBe("ai_invalid_output");
    const h = harness([new TransportError("api_error", "overloaded", 529, "req_x")]);
    expect(await codeOf(h.run())).toBe("ai_error");
    expect(h.records[0]).toMatchObject({ status: "error", requestId: "req_x" });
  });

  it("never fails the request because logging failed", async () => {
    const transport: StructuredTransport = { send: async () => ok('{"answer": 1}') };
    const res = await callStructured(
      {
        operation: "plan_shots",
        model: "m",
        promptVersion: "v",
        system: "s",
        user: "u",
        schema: Schema,
        maxTokens: 1,
        effort: "low",
        timeoutMs: 1,
      },
      { transport, logger: { log: async () => Promise.reject(new Error("db down")) } },
    );
    expect(res).toEqual({ answer: 1 });
  });
});

describe("pricing", () => {
  it("prices known models and returns null for unknown ones", () => {
    expect(
      estimateCostUsd("claude-haiku-5-5", {
        inputTokens: 1_000_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBe(0.1);
    expect(
      estimateCostUsd("some-other-model", { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    ).toBeNull();
  });
});

// Exercises the real Anthropic SDK (request building, structured output format, error
// classes) against a fake HTTP layer. The live test in tests/live hits the real API.
describe("anthropicTransport with the real SDK", () => {
  function sdkWith(fetchImpl: typeof fetch) {
    return new Anthropic({ apiKey: "test-key", fetch: fetchImpl, maxRetries: 0 });
  }

  it("sends a JSON-schema output format, the fallback beta and the effort level", async () => {
    let captured: { url: string; headers: Headers; body: Record<string, unknown> } | null = null;
    const fakeFetch: typeof fetch = async (input, init) => {
      captured = {
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)),
      };
      return new Response(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5-5",
          content: [{ type: "text", text: JSON.stringify(interpretFixture()) }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1200, output_tokens: 800, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        }),
        { status: 200, headers: { "content-type": "application/json", "request-id": "req_abc" } },
      );
    };

    const records: AiCallRecord[] = [];
    const ai = createAiService(anthropicTransport(sdkWith(fakeFetch)), { timeoutMs: 5_000, provider: "anthropic" });
    const out = await ai.interpretRequest("8 seconds of the Lucky entrance", "en", {
      logger: { log: async (r) => void records.push(r) },
    });

    expect(InterpretOutput.parse(out).spec.difficulty).toBe("T2");
    const c = captured!;
    expect(c.url).toContain("/v1/messages");
    expect(c.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(c.body.model).toBe("claude-sonnet-5-5");
    expect(c.body.fallbacks).toBe("default");
    const oc = c.body.output_config as { format: { type: string; schema: Record<string, unknown> }; effort: string };
    expect(oc.effort).toBe("medium");
    expect(oc.format.type).toBe("json_schema");
    expect(oc.format.schema.type).toBe("object");
    expect(records[0]).toMatchObject({ status: "ok", requestId: "req_abc", inputTokens: 1200 });
  });

  it("classifies an SDK timeout as a transport timeout", async () => {
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const t = anthropicTransport(sdkWith(hang));
    await expect(
      t.send({
        model: "claude-sonnet-5-5",
        system: "s",
        user: "u",
        schema: Schema,
        maxTokens: 10,
        effort: "low",
        timeoutMs: 50,
      }),
    ).rejects.toMatchObject({ kind: "timeout" });
  });

  it("classifies HTTP errors as api_error with status", async () => {
    const overloaded: typeof fetch = async () =>
      new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), {
        status: 529,
        headers: { "content-type": "application/json", "request-id": "req_err" },
      });
    await expect(
      anthropicTransport(sdkWith(overloaded)).send({
        model: "m",
        system: "s",
        user: "u",
        schema: Schema,
        maxTokens: 10,
        effort: "low",
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ kind: "api_error", status: 529 });
  });
});
