import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { AiCallRecord } from "@/modules/ai/logger";
import { createAiService } from "@/modules/ai/service";
import { anthropicTransport } from "@/modules/ai/transport";
import { InterpretOutput, PlanOutput, specFromInterpretation } from "@/modules/task/spec";
import { LUCKY_REQUEST } from "../fixtures";

// Calls the real Claude API (costs a few cents). Run with: npm run test:live
const key = process.env.ANTHROPIC_API_KEY;

describe.skipIf(!key)("Claude API structured output (live)", () => {
  const records: AiCallRecord[] = [];
  const logger = { log: async (r: AiCallRecord) => void records.push(r) };
  const ai = createAiService(anthropicTransport(new Anthropic({ apiKey: key })), { timeoutMs: 120_000 });

  it("screens, interprets and plans the Lucky request", async () => {
    const safety = await ai.screenRequest(LUCKY_REQUEST, { logger });
    expect(safety.verdict).toBe("allow");

    const interp = InterpretOutput.parse(await ai.interpretRequest(LUCKY_REQUEST, "en", { logger }));
    expect(interp.spec.deliverable.orientation).toBe("vertical");
    expect(interp.spec.deliverable.totalDurationSec).toBe(8);
    expect(interp.locationQuery?.toLowerCase()).toContain("lucky");

    const plan = PlanOutput.parse(
      await ai.planShots(
        {
          spec: specFromInterpretation(interp),
          lang: "en",
          location: {
            label: "Lucky Apartments",
            googleName: null,
            googleAddress: null,
            shootLat: 43.0719,
            shootLng: -89.3995,
            shootHeadingDeg: 0,
            userNotes: null,
            toTarget: { bearingDeg: 0, compass: "N", distanceM: 45 },
            streetView: "unknown",
          },
        },
        { logger },
      ),
    );
    expect(plan.shots.length).toBeGreaterThan(0);
    expect(plan.shots.some((s) => s.movement.type === "push")).toBe(true);

    // Measured, not assumed: print what this run actually cost.
    console.table(
      records.map((r) => ({
        op: r.operation,
        model: r.servedModel,
        status: r.status,
        in: r.inputTokens,
        out: r.outputTokens,
        usd: r.estimatedCostUsd,
        ms: r.latencyMs,
      })),
    );
    expect(records.every((r) => r.status === "ok")).toBe(true);
  }, 300_000);
});
