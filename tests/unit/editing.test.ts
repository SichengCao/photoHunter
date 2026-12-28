import { describe, expect, it } from "vitest";
import { changedShotIds, diffSpecs, summarize } from "@/modules/task/diff";
import {
  acceptProposalRequest,
  draftReducer,
  DraftError,
  initDraft,
  isDirty,
  saveEditsRequest,
  type Proposal,
} from "@/modules/task/draft";
import { applyEdit, EditError, nextShotId, type SpecEdit } from "@/modules/task/edits";
import { mergeShot, shotChangeAffectsSequence } from "@/modules/task/proposals";
import { specFromInterpretation, specWithPlan, TaskSpec, type Shot } from "@/modules/task/spec";
import { suggestedEndFraming, validateSpec, type Issue } from "@/modules/task/validate";
import { interpretFixture, planFixture } from "../fixtures";

// Lucky: s1 static (stage 1) → s2 push (stage 2, same take) → s3 pan left (stage 3, same take).
const lucky = () =>
  TaskSpec.parse(specWithPlan(specFromInterpretation(interpretFixture(), "openai"), planFixture(), null));
// Like the draft reducer: new shots never take an id used in the starting spec.
const apply = (spec: TaskSpec, ...edits: SpecEdit[]) =>
  edits.reduce((acc, e) => applyEdit(acc, e, { reservedIds: spec.shots.map((x) => x.id) }), spec);
const codes = (issues: Issue[]) => issues.map((i) => `${i.severity}:${i.code}${i.shotId ? `@${i.shotId}` : ""}`);

describe("manual edits", () => {
  it("edit Task Spec fields without touching shots", () => {
    const base = lucky();
    const s = apply(
      base,
      { kind: "setDeliverable", patch: { totalDurationSec: 10, orientation: "horizontal", resolution: "4k" } },
      { kind: "setTimeOfDay", value: "golden_hour" },
      { kind: "setEquipment", value: "pro_camera" },
      { kind: "setList", field: "mustHave", items: ["Entrance visible", "  ", "Street visible"] },
    );
    expect(s.deliverable).toMatchObject({ totalDurationSec: 10, orientation: "horizontal", resolution: "4k" });
    expect(s.timeOfDay).toBe("golden_hour");
    expect(s.mustHave).toEqual(["Entrance visible", "Street visible"]);
    expect(s.shots).toEqual(base.shots);
    expect(base.deliverable.totalDurationSec).toBe(8); // inputs are never mutated
  });

  it("never reuses a deleted shot's id in a draft", () => {
    let d = initDraft(2, lucky());
    d = draftReducer(d, { type: "edit", edit: { kind: "deleteShot", shotId: "s3" } });
    d = draftReducer(d, { type: "edit", edit: { kind: "addShot", afterShotId: null } });
    expect(d.present.shots.map((x) => x.id)).toEqual(["s1", "s2", "s4"]);
    expect(diffSpecs(d.base.spec, d.present).map((c) => c.kind)).toEqual(
      expect.arrayContaining(["shotRemoved", "shotAdded"]),
    );
  });

  it("add, duplicate, delete and reorder shots with stable, unique ids", () => {
    let s = apply(lucky(), { kind: "addShot", afterShotId: "s1" });
    expect(s.shots.map((x) => x.id)).toEqual(["s1", "s4", "s2", "s3"]);
    s = apply(s, { kind: "duplicateShot", shotId: "s2" });
    expect(s.shots.map((x) => x.id)).toEqual(["s1", "s4", "s2", "s5", "s3"]);
    expect(s.shots[3].continuesPrevious).toBe(false); // a copy is a separate take until the buyer says otherwise
    s = apply(s, { kind: "deleteShot", shotId: "s4" }, { kind: "moveShot", shotId: "s3", toIndex: 0 });
    expect(s.shots.map((x) => x.id)).toEqual(["s3", "s1", "s2", "s5"]);
    expect(nextShotId(s.shots)).toBe("s4");
    expect(() => applyEdit(s, { kind: "deleteShot", shotId: "s99" })).toThrow(EditError);
  });

  it("edit framing, movement, duration, subjects, instructions and criteria of one shot", () => {
    const s = apply(
      lucky(),
      { kind: "updateMovement", shotId: "s2", patch: { endFraming: "close", speed: "medium" } },
      {
        kind: "updateShot",
        shotId: "s2",
        patch: { durationSec: 3, subjects: ["Entrance"], instructions: ["Walk slowly"] },
      },
      { kind: "setPlacement", shotId: "s2", placementNote: "Toward the entrance" },
      { kind: "addCriterion", shotId: "s2", text: "The door handle is visible at the end" },
      { kind: "updateCriterion", shotId: "s2", index: 0, text: "Entrance grows in frame during the push" },
      { kind: "deleteCriterion", shotId: "s3", index: 0 },
    );
    const s2 = s.shots[1];
    expect(s2.movement).toMatchObject({ type: "push", endFraming: "close", speed: "medium" });
    expect(s2.durationSec).toBe(3);
    expect(s2.camera.placementNote).toBe("Toward the entrance");
    expect(s2.acceptance.map((a) => a.text)).toEqual([
      "Entrance grows in frame during the push",
      "The door handle is visible at the end",
    ]);
    expect(s.shots[2].acceptance).toEqual([]);
  });

  it("lets the buyer confirm an AI suggestion, and only an AI suggestion", () => {
    const s = apply(lucky(), { kind: "confirmCriterion", shotId: "s3", index: 0 });
    expect(s.shots[2].acceptance[0].category).toBe("buyer_confirmed");
    expect(() => applyEdit(s, { kind: "confirmCriterion", shotId: "s1", index: 0 })).toThrow(/only AI suggestions/);
  });
});

describe("platform technical standard is protected", () => {
  const withTechnical = () => {
    const s = lucky();
    s.shots[0].acceptance.push({ text: "Footage plays without corruption", category: "technical_required" });
    return s;
  };

  it("buyer-added criteria are buyer requirements", () => {
    const s = apply(lucky(), { kind: "addCriterion", shotId: "s1", text: "Sign is readable" });
    expect(s.shots[0].acceptance.at(-1)).toEqual({ text: "Sign is readable", category: "buyer_explicit" });
  });

  it("technical criteria cannot be edited or deleted; AI suggestions can", () => {
    const s = withTechnical();
    const i = s.shots[0].acceptance.length - 1;
    expect(() => applyEdit(s, { kind: "updateCriterion", shotId: "s1", index: i, text: "x" })).toThrow(
      /technical standard/,
    );
    expect(() => applyEdit(s, { kind: "deleteCriterion", shotId: "s1", index: i })).toThrow(/technical standard/);
    expect(() => applyEdit(s, { kind: "deleteCriterion", shotId: "s1", index: 0 })).not.toThrow();
  });

  it("a saved spec that drops, rewrites or invents technical criteria is rejected", () => {
    const base = withTechnical();
    const dropped = structuredClone(base);
    dropped.shots[0].acceptance.pop();
    expect(codes(validateSpec(dropped, { base }))).toContain("error:technical_protected@s1");
    const invented = structuredClone(base);
    invented.shots[1].acceptance.push({ text: "Made-up standard", category: "technical_required" });
    expect(codes(validateSpec(invented, { base }))).toContain("error:technical_protected@s2");
    expect(codes(validateSpec(structuredClone(base), { base }))).not.toContain("error:technical_protected@s1");
  });
});

describe("validation after edits (nothing is fixed silently)", () => {
  const ctx = (base: TaskSpec) => ({ base, original: base });

  it("changing the push to a pan: direction error, then a stage warning once the direction is valid", () => {
    const base = lucky();
    const asPan = apply(base, { kind: "updateMovement", shotId: "s2", patch: { type: "pan" } });
    expect(codes(validateSpec(asPan, ctx(base)))).toContain("error:direction_mismatch@s2");
    expect(asPan.shots[1].movement.direction).toBe("forward"); // left exactly as it was

    const fixed = apply(asPan, {
      kind: "updateMovement",
      shotId: "s2",
      patch: { direction: "right", endFraming: "wide" },
    });
    const issues = codes(validateSpec(fixed, ctx(base)));
    expect(issues).not.toContain("error:direction_mismatch@s2");
    expect(issues).toContain("warning:stage_movement@s2"); // stage 2 asked for a push
    expect(issues).toContain("warning:instructions_review@s2"); // the text still describes a push

    const rewritten = apply(fixed, { kind: "updateShot", shotId: "s2", patch: { instructions: ["Pan right slowly across the facade"] } });
    expect(codes(validateSpec(rewritten, ctx(base)))).not.toContain("warning:instructions_review@s2");
  });

  it("a push that does not tighten is an error with a suggested fix, never auto-corrected", () => {
    const base = lucky();
    const flat = apply(base, { kind: "updateMovement", shotId: "s2", patch: { endFraming: "wide" } });
    expect(codes(validateSpec(flat, ctx(base)))).toContain("error:framing_rule@s2");
    expect(flat.shots[1].movement.endFraming).toBe("wide");
    expect(suggestedEndFraming("push", "wide")).toBe("medium");
    expect(suggestedEndFraming("pull", "extreme_wide")).toBeNull();
  });

  it("changing the aspect ratio or time of day is a constraint change to confirm, and differs from the original", () => {
    const base = lucky();
    const s = apply(
      base,
      { kind: "setDeliverable", patch: { orientation: "horizontal" } },
      { kind: "setTimeOfDay", value: "night" },
    );
    const issues = validateSpec(s, ctx(base));
    expect(codes(issues)).toEqual(expect.arrayContaining(["warning:constraint_changed", "info:differs_from_original"]));
    expect(
      issues.find((i) => i.params?.field === "orientation" && i.code === "constraint_changed")?.params,
    ).toMatchObject({
      before: "vertical",
      after: "horizontal",
    });
  });

  it("editing one shot's duration warns when the total no longer matches the requested length", () => {
    const base = lucky();
    const s = apply(base, { kind: "updateShot", shotId: "s1", patch: { durationSec: 6 } });
    const d = validateSpec(s, ctx(base)).find((i) => i.code === "duration_mismatch");
    expect(d?.params).toMatchObject({ total: 11, target: 8 }); // 6 + 3 + 2
  });

  it("reordering or deleting requested stages is flagged", () => {
    const base = lucky();
    expect(codes(validateSpec(apply(base, { kind: "moveShot", shotId: "s3", toIndex: 0 }), ctx(base)))).toContain(
      "warning:stage_order@s1",
    );
    expect(codes(validateSpec(apply(base, { kind: "deleteShot", shotId: "s1" }), ctx(base)))).toContain(
      "warning:stage_missing",
    );
  });

  it("removing a must-have item is a constraint change; absolute directions are errors", () => {
    const base = lucky();
    const s = apply(
      base,
      { kind: "setList", field: "mustHave", items: [] },
      { kind: "updateShot", shotId: "s1", patch: { instructions: ["Face south"] } },
    );
    expect(codes(validateSpec(s, ctx(base)))).toEqual(
      expect.arrayContaining(["warning:constraint_changed", "error:absolute_direction@s1"]),
    );
  });

  it("gives the same issue id on re-validation, so acknowledgements stick", () => {
    const base = lucky();
    const s = apply(base, { kind: "setDeliverable", patch: { totalDurationSec: 10 } });
    expect(validateSpec(s, ctx(base)).map((i) => i.id)).toEqual(
      validateSpec(structuredClone(s), ctx(base)).map((i) => i.id),
    );
  });

  it("an unchanged valid plan has no warnings or errors", () => {
    const base = lucky();
    expect(validateSpec(base, ctx(base)).filter((i) => i.severity !== "info")).toEqual([]);
  });
});

describe("diff", () => {
  it("aligns shots by id and reports adds, removals, moves and field changes", () => {
    const a = lucky();
    const b = apply(
      a,
      { kind: "deleteShot", shotId: "s1" },
      { kind: "addShot", afterShotId: null },
      { kind: "moveShot", shotId: "s3", toIndex: 0 },
      { kind: "updateShot", shotId: "s2", patch: { durationSec: 5 } },
      { kind: "setTimeOfDay", value: "morning" },
    );
    const changes = diffSpecs(a, b);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "field", path: "timeOfDay", before: "daytime", after: "morning" }),
        expect.objectContaining({ kind: "shotRemoved", shotId: "s1" }),
        // The new shot does not reuse the deleted shot's id, so it shows as removed + added.
        expect.objectContaining({ kind: "shotAdded", shotId: "s4" }),
        expect.objectContaining({ kind: "shotMoved", shotId: "s3" }),
        expect.objectContaining({ kind: "shotField", shotId: "s2", path: "durationSec", before: 3, after: 5 }),
      ]),
    );
    expect(summarize(changes)).toMatch(
      /Changed timeOfDay; added 1 shot\(s\); removed 1 shot\(s\); reordered shots; edited/,
    );
    expect(diffSpecs(a, structuredClone(a))).toEqual([]);
  });
});

describe("draft: local edits and AI proposals in one model", () => {
  const proposalFor = (base: TaskSpec, spec: TaskSpec, source: Proposal["source"] = "ai_plan"): Proposal => ({
    source,
    spec,
    summary: "AI alternative",
    instruction: "make it calmer",
    targetShotId: source === "ai_shot" ? "s2" : null,
    changes: diffSpecs(base, spec),
    affectsSequence: false,
    issues: [],
  });

  it("undo, redo and discard work locally", () => {
    let d = initDraft(2, lucky());
    d = draftReducer(d, { type: "edit", edit: { kind: "updateShot", shotId: "s1", patch: { durationSec: 3 } } });
    d = draftReducer(d, { type: "edit", edit: { kind: "setTimeOfDay", value: "morning" } });
    expect(isDirty(d)).toBe(true);
    d = draftReducer(d, { type: "undo" });
    expect(d.present.timeOfDay).toBe("daytime");
    expect(d.present.shots[0].durationSec).toBe(3);
    d = draftReducer(d, { type: "redo" });
    expect(d.present.timeOfDay).toBe("morning");
    d = draftReducer(d, { type: "discardAll" });
    expect(isDirty(d)).toBe(false);
    expect(d.present).toEqual(d.base.spec);
  });

  it("a new edit clears the redo stack", () => {
    let d = initDraft(2, lucky());
    d = draftReducer(d, { type: "edit", edit: { kind: "setTimeOfDay", value: "morning" } });
    d = draftReducer(d, { type: "undo" });
    d = draftReducer(d, { type: "edit", edit: { kind: "setTimeOfDay", value: "night" } });
    expect(d.future).toEqual([]);
  });

  it("builds a user_edit save request with an automatic summary", () => {
    let d = initDraft(2, lucky());
    d = draftReducer(d, { type: "edit", edit: { kind: "updateShot", shotId: "s1", patch: { durationSec: 4 } } });
    const req = saveEditsRequest(d, ["duration_mismatch::"]);
    expect(req).toMatchObject({
      baseVersion: 2,
      revision: { source: "user_edit", baseVersion: 2, acknowledgedWarnings: ["duration_mismatch::"] },
    });
    expect(req.revision.summary).toBe("Edited s1");
  });

  it("an AI proposal waits for accept or discard; it needs a clean draft and blocks edits meanwhile", () => {
    const base = lucky();
    let d = initDraft(3, base);
    const alt = apply(base, { kind: "updateShot", shotId: "s2", patch: { durationSec: 5 } });

    const dirty = draftReducer(d, { type: "edit", edit: { kind: "setTimeOfDay", value: "morning" } });
    expect(() => draftReducer(dirty, { type: "propose", proposal: proposalFor(base, alt) })).toThrow(DraftError);

    d = draftReducer(d, { type: "propose", proposal: proposalFor(base, alt, "ai_shot") });
    expect(() => draftReducer(d, { type: "edit", edit: { kind: "setTimeOfDay", value: "night" } })).toThrow(DraftError);
    expect(d.present).toEqual(base); // nothing applied until accepted

    const req = acceptProposalRequest(d, []);
    expect(req.spec).toEqual(alt);
    expect(req.revision).toMatchObject({
      source: "ai_shot",
      instruction: "make it calmer",
      targetShotId: "s2",
      baseVersion: 3,
    });

    const discarded = draftReducer(d, { type: "discardProposal" });
    expect(discarded.proposal).toBeNull();
    expect(discarded.present).toEqual(base);
  });
});

describe("single-shot regeneration rules", () => {
  const regenerated = (base: TaskSpec, patch: Partial<Shot>): Shot => ({ ...base.shots[1], ...patch });

  it("replaces only the target shot", () => {
    const base = lucky();
    const merged = mergeShot(
      base,
      "s2",
      regenerated(base, { name: "Slower push", instructions: ["Walk very slowly"] }),
    );
    expect(changedShotIds(diffSpecs(base, merged))).toEqual(["s2"]);
    expect(merged.shots[0]).toEqual(base.shots[0]);
    expect(merged.shots[2]).toEqual(base.shots[2]);
  });

  it("does not flag a change contained in the shot", () => {
    const base = lucky();
    const merged = mergeShot(base, "s2", regenerated(base, { instructions: ["Walk very slowly"], lens: "main" }));
    expect(shotChangeAffectsSequence(base, merged, "s2")).toEqual({ affects: false, reasons: [] });
  });

  it("flags changes that reach the whole sequence", () => {
    const base = lucky();
    const longer = mergeShot(base, "s2", regenerated(base, { durationSec: 6 }));
    expect(shotChangeAffectsSequence(base, longer, "s2").reasons).toContain("total_length");

    // s3 continues the same take and starts at medium; ending the push at close breaks the handover.
    const tighter = mergeShot(
      base,
      "s2",
      regenerated(base, { movement: { ...base.shots[1].movement, endFraming: "close" } }),
    );
    expect(shotChangeAffectsSequence(base, tighter, "s2").reasons).toContain("handover_out");

    const restaged = mergeShot(base, "s2", regenerated(base, { stage: null }));
    expect(shotChangeAffectsSequence(base, restaged, "s2").reasons).toContain("stage");

    const elsewhere = { ...mergeShot(base, "s2", regenerated(base, {})), timeOfDay: "night" as const };
    expect(shotChangeAffectsSequence(base, elsewhere, "s2").reasons).toContain("outside_shot");
  });
});
