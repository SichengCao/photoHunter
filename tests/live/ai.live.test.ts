import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { requireAiKey, serverEnv } from "@/env";
import { transportFor } from "@/modules/ai/providers";
import type { AiCallRecord } from "@/modules/ai/logger";
import { createAiService } from "@/modules/ai/service";
import { cameraChecks, checksForPrompt } from "@/modules/storyboard/checks";
import { InterpretOutput, PlanOutput, specFromInterpretation } from "@/modules/task/spec";
import { TEMPLATES } from "@/lib/i18n/dict";

// The full Lucky template, which says "recorded during the daytime".
const LUCKY_REQUEST = TEMPLATES.en.lucky;

// Calls the configured provider's real API (AI_PROVIDER, default openai; costs a few cents).
// Run with: npm run test:live
const env = serverEnv();
const hasKey = env.AI_PROVIDER === "openai" ? Boolean(env.OPENAI_API_KEY) : Boolean(env.ANTHROPIC_API_KEY);

describe.skipIf(!hasKey)(`${env.AI_PROVIDER} structured output (live)`, () => {
  it("screens, interprets and plans the Lucky request", async () => {
    const records: AiCallRecord[] = [];
    const logger = { log: async (r: AiCallRecord) => void records.push(r) };
    const ai = createAiService(transportFor(env.AI_PROVIDER, requireAiKey(env)), {
      timeoutMs: 180_000,
      provider: env.AI_PROVIDER,
    });

    try {
      const safety = await ai.screenRequest(LUCKY_REQUEST, { logger });
      expect(safety.verdict).toBe("allow");

      const interp = InterpretOutput.parse(await ai.interpretRequest(LUCKY_REQUEST, "en", { logger }));
      expect(interp.spec.deliverable.orientation).toBe("vertical");
      expect(interp.spec.deliverable.totalDurationSec).toBe(8);
      expect(interp.locationQuery?.toLowerCase()).toContain("lucky");
      // Regression: "daytime" must not be narrowed to "midday".
      expect(interp.spec.timeOfDay).toBe("daytime");

      // The buyer's real run: ~11 m from the place point, facing north, away from it.
      const shoot = { lat: 43.073041, lng: -89.398318 };
      const target = { lat: 43.0729455, lng: -89.398334 };
      const checks = cameraChecks({ shoot, headingDeg: 0, target, orientation: "vertical" });

      const plan = PlanOutput.parse(
        await ai.planShots(
          {
            spec: specFromInterpretation(interp, env.AI_PROVIDER),
            lang: "en",
            location: {
              label: "Lucky Apartments",
              googleName: null,
              googleAddress: null,
              shootLat: shoot.lat,
              shootLng: shoot.lng,
              shootHeadingDeg: 0,
              userNotes: null,
              toTarget: { bearingDeg: 187, compass: "S", distanceM: 11 },
              streetView: "available",
            },
            cameraChecks: checksForPrompt(checks),
          },
          { logger },
        ),
      );
      expect(plan.shots.length).toBeGreaterThan(0);
      const push = plan.shots.find((s) => s.movement.type === "push");
      expect(push).toBeDefined();
      // Regression: a push must end tighter than it starts (enforced by the schema too).
      expect(push!.movement.endFraming).not.toBe(push!.movement.startFraming);
      expect(JSON.stringify(plan)).not.toMatch(/midday|noon/i);
      console.log("planNotes:", plan.planNotes);
    } finally {
      // Measured, not assumed: keep what this run actually cost, even if it failed.
      const dir = path.resolve(import.meta.dirname, "../../eval/results");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `live-${env.AI_PROVIDER}-${Date.now()}.json`), JSON.stringify(records, null, 2));
      console.table(
        records.map((r) => ({
          op: r.operation,
          model: r.servedModel,
          status: r.status,
          in: r.inputTokens,
          cached: r.cacheReadTokens,
          out: r.outputTokens,
          usd: r.estimatedCostUsd,
          s: (r.latencyMs / 1000).toFixed(1),
          err: r.errorMessage?.slice(0, 120),
        })),
      );
    }
    expect(records.every((r) => r.status === "ok")).toBe(true);
  }, 600_000);
});
