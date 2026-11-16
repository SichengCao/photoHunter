import { describe, expect, it } from "vitest";
import {
  MAX_MANDATORY_PER_SHOT,
  PlannedShot,
  stripCategoryPrefix,
  hasAbsoluteDirection,
  InterpretOutput,
  MovementParams,
  normalizeSpec,
  planSchemaFor,
  PlanOutput,
  stageProblems,
  TaskSpec,
  specFromInterpretation,
  specWithPlan,
} from "@/modules/task/spec";
import { interpretFixture, planFixture } from "../fixtures";

// The fixture's plan carries out the fixture's three requested stages.
const staged = planSchemaFor(interpretFixture().spec.sequence);

describe("Task Spec schemas", () => {
  it("accepts a valid interpretation and plan", () => {
    expect(InterpretOutput.safeParse(interpretFixture()).success).toBe(true);
    expect(planSchemaFor(interpretFixture().spec.sequence).safeParse(planFixture()).success).toBe(true);
    // Without a requested sequence, stage numbers point at nothing.
    expect(PlanOutput.safeParse(planFixture()).success).toBe(false);
  });

  it("builds a stored spec marked as unverified AI camera suggestions", () => {
    const spec = specWithPlan(specFromInterpretation(interpretFixture(), "openai"), planFixture(), null);
    const parsed = TaskSpec.parse(spec);
    expect(parsed.schemaVersion).toBe(3);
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
    expect(staged.safeParse(plan).success).toBe(false);

    const plan2 = planFixture();
    plan2.shots[1].id = "s1"; // duplicate id
    expect(staged.safeParse(plan2).success).toBe(false);

    const plan3 = planFixture();
    plan3.shots[0].camera.distanceToSubjectM = -1;
    expect(staged.safeParse(plan3).success).toBe(false);

    const i = interpretFixture();
    i.spec.deliverable.totalDurationSec = 0;
    expect(InterpretOutput.safeParse(i).success).toBe(false);

    expect(PlanOutput.safeParse({ shots: [], planNotes: [] }).success).toBe(false);
    expect(PlanOutput.safeParse({ shots: "nope" }).success).toBe(false);
  });

  it("rejects absolute directions in shot text but allows relative ones", () => {
    for (const bad of [
      "Face south toward the door",
      "朝南拍摄入口",
      "Point the camera at 187°",
      "Use bearing 0 from the curb",
      "turn N",
    ]) {
      expect(hasAbsoluteDirection(bad), bad).toBe(true);
    }
    for (const ok of [
      "Face the entrance",
      "Pan left to the street",
      "从拍摄位置朝向入口",
      "Stand on the south sidewalk",
      "向左摇到街道",
    ]) {
      expect(hasAbsoluteDirection(ok), ok).toBe(false);
    }
    const plan = planFixture();
    plan.shots[1].instructions = ["Face south and walk slowly"];
    expect(staged.safeParse(plan).success).toBe(false);
    const plan2 = planFixture();
    plan2.shots[0].camera.placementNote = "从拍摄位置面向北";
    expect(staged.safeParse(plan2).success).toBe(false);
  });

  describe("requested stages (2026-11-15 Lucky regression: wide hold merged into the push)", () => {
    const seq = interpretFixture().spec.sequence; // static, push, pan

    it("accepts a plan that carries out every stage in order", () => {
      expect(planSchemaFor(seq).safeParse(planFixture()).success).toBe(true);
    });

    it("rejects a plan that merges the establishing hold into the push", () => {
      const p = planFixture();
      p.shots = [{ ...p.shots[1], stage: 0 }, p.shots[2]]; // push labelled as stage 0, no static shot
      const problems = stageProblems(p.shots, seq);
      expect(problems.join("\n")).toMatch(/asks for static, got push/);
      expect(problems.join("\n")).toMatch(/stage 1 .* has no shot/);
      expect(planSchemaFor(seq).safeParse(p).success).toBe(false);
    });

    it("rejects stages out of order or beyond the sequence", () => {
      const p = planFixture();
      p.shots = [p.shots[0], p.shots[2], p.shots[1]];
      expect(stageProblems(p.shots, seq).join()).toMatch(/requested order/);
      const q = planFixture();
      q.shots[2].stage = 5;
      expect(stageProblems(q.shots, seq).join()).toMatch(/does not exist/);
    });

    it("allows several shots for one stage and extra shots outside the sequence", () => {
      const p = planFixture();
      p.shots.splice(2, 0, { ...p.shots[1], id: "s9" }); // two push shots for stage 1
      p.shots.push({ ...p.shots[0], id: "s8", stage: null, continuesPrevious: false });
      expect(stageProblems(p.shots, seq)).toEqual([]);
    });

    it("does not force a number of shots when the buyer gave no order", () => {
      const p = planFixture();
      p.shots = p.shots.map((s) => ({ ...s, stage: null }));
      expect(planSchemaFor([]).safeParse(p).success).toBe(true);
      expect(planSchemaFor([]).safeParse({ ...p, shots: [p.shots[0]] }).success).toBe(true);
    });
  });

  it("reads a stored v1 spec without changing it", () => {
    // Shape of the spec saved on 2026-11-15 (v1): per-shot facing, push wide → wide, midday.
    const v1 = {
      ...interpretFixture().spec,
      sequence: undefined,
      timeOfDay: "midday",
      schemaVersion: 1,
      locationQuery: "Lucky Apartments",
      ambiguities: [],
      planNotes: [],
      provenance: { generatedBy: "openai", cameraParams: "ai_suggestion_unverified" },
      shots: [
        {
          ...planFixture().shots[1],
          stage: undefined,
          continuesPrevious: undefined,
          movement: { type: "push", direction: "forward", speed: "slow", startFraming: "wide", endFraming: "wide" },
          camera: {
            placementNote: "Toward the building",
            facingBearingDeg: 187,
            distanceToSubjectM: 11,
            heightM: null,
          },
          acceptance: [
            { text: "Required: entrance visible", required: true },
            { text: "Nice light", required: false },
          ],
        },
      ],
    };
    const frozen = JSON.stringify(v1);
    const n = normalizeSpec(JSON.parse(frozen));
    expect(n).not.toBeNull();
    expect(n!.timeOfDay).toBe("midday"); // history is shown as it was
    expect(n!.sequence).toEqual([]);
    expect(n!.direction).toBeNull();
    expect("facingBearingDeg" in n!.shots[0].camera).toBe(false);
    // Criteria saved before sources were recorded are not relabelled as buyer requirements.
    expect(n!.shots[0].acceptance.map((a) => a.category)).toEqual(["legacy_required", "ai_recommended"]);
    expect(JSON.stringify(v1)).toBe(frozen); // input untouched
    expect(normalizeSpec({ schemaVersion: 9 })).toBeNull();
  });

  describe("acceptance criterion sources", () => {
    it("does not let the AI claim buyer confirmation", () => {
      const shot = { ...planFixture().shots[0], acceptance: [{ text: "Facade visible", category: "buyer_confirmed" }] };
      expect(PlannedShot.safeParse(shot).success).toBe(false);
    });

    it(`allows at most ${MAX_MANDATORY_PER_SHOT} mandatory criteria per shot, but more optional ones`, () => {
      const many = (category: string, n: number) =>
        Array.from({ length: n }, (_, i) => ({ text: `Check ${i}`, category }));
      const base = planFixture().shots[0];
      expect(
        PlannedShot.safeParse({ ...base, acceptance: many("buyer_explicit", MAX_MANDATORY_PER_SHOT + 1) }).success,
      ).toBe(false);
      expect(
        PlannedShot.safeParse({ ...base, acceptance: [...many("buyer_explicit", 2), ...many("ai_recommended", 4)] })
          .success,
      ).toBe(true);
    });

    it("strips a duplicated 'Required' prefix from criterion text", () => {
      expect(stripCategoryPrefix("必需：开场全景完整包含整栋楼")).toBe("开场全景完整包含整栋楼");
      expect(stripCategoryPrefix("Required: entrance visible")).toBe("entrance visible");
      expect(stripCategoryPrefix("Entrance visible")).toBe("Entrance visible");
      const p = planFixture();
      p.shots[0].acceptance[0].text = "必须：整栋楼完整入画";
      const spec = specWithPlan(specFromInterpretation(interpretFixture(), "openai"), p, null);
      expect(spec.shots[0].acceptance[0].text).toBe("整栋楼完整入画");
    });
  });

  it("keeps unspecified orientation and color profile as null instead of defaulting", () => {
    const i = interpretFixture();
    i.spec.deliverable.orientation = null;
    i.spec.deliverable.colorProfile = null;
    const spec = TaskSpec.parse(specFromInterpretation(InterpretOutput.parse(i), "openai"));
    expect(spec.deliverable.orientation).toBeNull();
    expect(spec.deliverable.colorProfile).toBeNull();
  });

  it("rejects a stored spec from a different schema version", () => {
    const spec = { ...specFromInterpretation(interpretFixture(), "openai"), schemaVersion: 4 };
    expect(TaskSpec.safeParse(spec).success).toBe(false);
  });
});
