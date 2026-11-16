import OpenAI from "openai";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import type { AiCallRecord } from "@/modules/ai/logger";
import { openaiTransport } from "@/modules/ai/openai-transport";
import { createAiService } from "@/modules/ai/service";
import { callStructured } from "@/modules/ai/structured";
import { InterpretOutput } from "@/modules/task/spec";
import { interpretFixture } from "../fixtures";

// Exercises the real OpenAI SDK (request building, Structured Outputs format, error classes)
// against a fake HTTP layer. tests/live hits the real API.
const sdkWith = (f: typeof fetch) => new OpenAI({ apiKey: "test-key", fetch: f, maxRetries: 0 });

function responseBody(over: Record<string, unknown> = {}, content: unknown[] = []) {
  return {
    id: "resp_1",
    object: "response",
    created_at: 0,
    status: "completed",
    model: "gpt-6.1-sol-2026-10-01",
    incomplete_details: null,
    output: [{ type: "message", id: "msg_1", role: "assistant", status: "completed", content }],
    usage: {
      input_tokens: 1500,
      input_tokens_details: { cached_tokens: 500 },
      output_tokens: 800,
      output_tokens_details: { reasoning_tokens: 300 },
      total_tokens: 2300,
    },
    ...over,
  };
}

const reply =
  (body: unknown, status = 200): typeof fetch =>
  async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", "x-request-id": "req_oa" },
    });

const Schema = z.object({ answer: z.number() });
const req = {
  model: "gpt-6-luna",
  system: "s",
  user: "u",
  schema: Schema,
  maxTokens: 100,
  effort: "low" as const,
  timeoutMs: 1000,
};

describe("openaiTransport with the real SDK", () => {
  it("sends a strict JSON-schema text format and reasoning effort, and prices cached tokens separately", async () => {
    let body: Record<string, unknown> = {};
    const f: typeof fetch = async (input, init) => {
      expect(String(input)).toContain("/v1/responses");
      body = JSON.parse(String(init?.body));
      return reply(
        responseBody({}, [{ type: "output_text", text: JSON.stringify(interpretFixture()), annotations: [] }]),
      )(input, init);
    };
    const records: AiCallRecord[] = [];
    const ai = createAiService(openaiTransport(sdkWith(f)), { timeoutMs: 5_000, provider: "openai" });
    const out = await ai.interpretRequest("8 seconds of the Lucky entrance", "en", {
      logger: { log: async (r) => void records.push(r) },
    });

    expect(InterpretOutput.parse(out).spec.difficulty).toBe("T2");
    expect(body.model).toBe("gpt-6.1-sol");
    expect(body.reasoning).toEqual({ effort: "medium" });
    expect(body.store).toBe(false);
    const fmt = (body.text as { format: { type: string; strict: boolean; schema: { type: string } } }).format;
    expect(fmt.type).toBe("json_schema");
    expect(fmt.strict).toBe(true);
    expect(fmt.schema.type).toBe("object");

    // 1000 uncached × $2 + 500 cached × $0.10 + 800 out × $10, per MTok; snapshot priced as base model.
    expect(records[0]).toMatchObject({ status: "ok", requestId: "req_oa", inputTokens: 1000, cacheReadTokens: 500 });
    expect(records[0].estimatedCostUsd).toBeCloseTo(0.01005, 6);
  });

  it("maps a refusal and a truncated response", async () => {
    const refusal = openaiTransport(sdkWith(reply(responseBody({}, [{ type: "refusal", refusal: "no" }]))));
    expect((await refusal.send(req)).stopReason).toBe("refusal");

    const cut = openaiTransport(
      sdkWith(
        reply(
          responseBody({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }, [
            { type: "output_text", text: '{"ans', annotations: [] },
          ]),
        ),
      ),
    );
    const logs: AiCallRecord[] = [];
    await expect(
      callStructured(
        { ...req, operation: "plan_shots", promptVersion: "v" },
        { transport: cut, logger: { log: async (r) => void logs.push(r) } },
      ),
    ).rejects.toMatchObject({ code: "ai_invalid_output" });
    expect(logs[0]).toMatchObject({ status: "max_tokens", outputTokens: 800 });
  });

  it("reports an empty balance as a configuration problem, not a transient error", async () => {
    const broke = openaiTransport(
      sdkWith(
        reply(
          {
            error: {
              message: "You have no credits remaining.",
              type: "insufficient_quota",
              code: "insufficient_quota",
            },
          },
          429,
        ),
      ),
    );
    await expect(
      callStructured(
        { ...req, operation: "screen_request", promptVersion: "v" },
        { transport: broke, logger: { log: async () => {} } },
      ),
    ).rejects.toMatchObject({ code: "not_configured" });
  });

  it("classifies timeouts and HTTP errors", async () => {
    const hang: typeof fetch = (_i, init) =>
      new Promise((_r, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
      );
    await expect(openaiTransport(sdkWith(hang)).send({ ...req, timeoutMs: 50 })).rejects.toMatchObject({
      kind: "timeout",
    });
    await expect(
      openaiTransport(sdkWith(reply({ error: { message: "Rate limit", type: "rate_limit" } }, 429))).send(req),
    ).rejects.toMatchObject({ kind: "api_error", status: 429 });
  });
});
