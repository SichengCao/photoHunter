import { describe, expect, it } from "vitest";
import {
  InterpretOutput,
  MovementParams,
  PlanOutput,
  TaskSpec,
  specFromInterpretation,
  specWithPlan,
} from "@/modules/task/spec";
import { interpretFixture, planFixture } from "../fixtures";

describe("Task Spec schemas", () => {
  it("accepts a valid interpretation and plan", () => {
    expect(InterpretOutput.safeParse(interpretFixture()).success).toBe(true);
    expect(PlanOutput.safeParse(planFixture()).success).toBe(true);
  });

  it("builds a stored spec marked as unverified AI camera suggestions", () => {
    const spec = specWithPlan(specFromInterpretation(interpretFixture(), "openai"), planFixture());
    const parsed = TaskSpec.parse(spec);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.provenance.cameraParams).toBe("ai_suggestion_unverified");
    expect(parsed.shots).toHaveLength(3);
  });

  it.each([
    [{ type: "pan", direction: "none" }],
    [{ type: "push", direction: "backward" }],
    [{ type: "static", direction: "left" }],
    [{ type: "tilt", direction: "left" }],
  ])("rejects a movement whose direction does not fit its type: %o", (bad) => {
    const m = { speed: "slow", startFraming: "wide", endFraming: "wide", ...bad };
    expect(MovementParams.safeParse(m).success).toBe(false);
  });

  it.each([
    ["push", "wide", "wide", false], // the 2026-11-15 Lucky plan: a push that never got tighter
    ["push", "wide", "medium", true],
    ["push", "medium", "wide", false],
    ["pull", "close", "wide", true],
    ["pull", "wide", "close", false],
    ["static", "wide", "medium", false],
    ["static", "wide", "wide", true],
    ["pan", "medium", "medium", true],
  ])("framing change for %s %s → %s is valid: %s", (type, startFraming, endFraming, ok) => {
    const direction = { push: "forward", pull: "backward", static: "none", pan: "left" }[type as string];
    const m = { type, direction, speed: "slow", startFraming, endFraming };
    expect(MovementParams.safeParse(m).success).toBe(ok);
  });

  it("keeps a broad daytime constraint as its own value", () => {
    const i = interpretFixture();
    i.spec.timeOfDay = "daytime";
    expect(InterpretOutput.parse(i).spec.timeOfDay).toBe("daytime");
  });

  it("rejects out-of-range and malformed values", () => {
    const plan = planFixture();
    plan.shots[0].durationSec = 0;
    expect(PlanOutput.safeParse(plan).success).toBe(false);

    const plan2 = planFixture();
    plan2.shots[1].id = "s1"; // duplicate id
    expect(PlanOutput.safeParse(plan2).success).toBe(false);

    const plan3 = planFixture();
    plan3.shots[0].camera.facingBearingDeg = 400;
    expect(PlanOutput.safeParse(plan3).success).toBe(false);

    const i = interpretFixture();
    i.spec.deliverable.totalDurationSec = 0;
    expect(InterpretOutput.safeParse(i).success).toBe(false);

    expect(PlanOutput.safeParse({ shots: [], planNotes: [] }).success).toBe(false);
    expect(PlanOutput.safeParse({ shots: "nope" }).success).toBe(false);
  });

  it("rejects a stored spec from a different schema version", () => {
    const spec = { ...specFromInterpretation(interpretFixture(), "openai"), schemaVersion: 2 };
    expect(TaskSpec.safeParse(spec).success).toBe(false);
  });
});
