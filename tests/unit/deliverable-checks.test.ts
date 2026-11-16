import { describe, expect, it } from "vitest";
import { deliverableChecks } from "@/modules/task/deliverable-checks";
import { specFromInterpretation } from "@/modules/task/spec";
import { interpretFixture } from "../fixtures";

const spec = (edit: (s: ReturnType<typeof interpretFixture>) => void = () => {}) => {
  const i = interpretFixture();
  edit(i);
  return specFromInterpretation(i, "openai");
};
const ids = (s: ReturnType<typeof spec>) => deliverableChecks(s).map((c) => c.id);

describe("whole-video checks derived from the Task Spec", () => {
  it("covers every buyer-set whole-video value, so none is lost to the per-shot limit", () => {
    // 2026-11-16 manual review: a one-shot Venice plan dropped "4K 10-bit Log" from acceptance.
    const venice = spec((i) => {
      i.spec.deliverable = {
        orientation: null,
        totalDurationSec: 10,
        resolution: "4k",
        frameRate: "any",
        colorProfile: "log",
      };
      i.spec.timeOfDay = "golden_hour";
    });
    const checks = deliverableChecks(venice);
    expect(checks.find((c) => c.id === "resolution")).toMatchObject({ category: "buyer_explicit", value: "4k" });
    expect(checks.find((c) => c.id === "colorProfile")).toMatchObject({ category: "buyer_explicit", value: "log" });
    expect(checks.find((c) => c.id === "timeOfDay")).toMatchObject({ value: "golden_hour" });
  });

  it("creates no check for unspecified values", () => {
    const vague = spec((i) => {
      i.spec.deliverable = {
        orientation: null,
        totalDurationSec: 10,
        resolution: "any",
        frameRate: "any",
        colorProfile: null,
      };
      i.spec.timeOfDay = "any";
    });
    expect(ids(vague)).toEqual(["length", "playable", "clean"]);
  });

  it("checks length and the platform standard items as technical requirements", () => {
    const checks = deliverableChecks(spec());
    expect(checks.find((c) => c.id === "length")).toMatchObject({ category: "technical_required", seconds: 8 });
    expect(checks.filter((c) => c.category === "technical_required").map((c) => c.id)).toEqual([
      "length",
      "playable",
      "clean",
    ]);
    expect(ids(spec())).toContain("orientation");
  });
});
