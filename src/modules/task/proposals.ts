// Pure helpers for AI revisions. The AI calls themselves come in M1d; the merge and the
// "does this reach beyond one shot?" rule are fixed here so the editing model supports them
// from the start.
import { diffSpecs, type Change } from "./diff";
import type { Shot, TaskSpec } from "./spec";

/** Replaces exactly one shot; every other shot and every spec field stays as it was. */
export function mergeShot(base: TaskSpec, shotId: string, regenerated: Shot): TaskSpec {
  const i = base.shots.findIndex((s) => s.id === shotId);
  if (i < 0) throw new Error(`shot ${shotId} not found`);
  const shots = base.shots.slice();
  shots[i] = { ...regenerated, id: shotId };
  return { ...base, shots };
}

/**
 * A single-shot regeneration "affects the sequence" when the buyer should look at more than
 * that shot: anything outside it changed, the total length no longer matches, its stage or
 * take continuity changed, or its framing no longer hands over to a neighbour filmed in the
 * same continuous take.
 */
export function shotChangeAffectsSequence(
  base: TaskSpec,
  proposed: TaskSpec,
  shotId: string,
): { affects: boolean; reasons: string[] } {
  const changes: Change[] = diffSpecs(base, proposed);
  const reasons: string[] = [];
  if (changes.some((c) => !("shotId" in c) || c.shotId !== shotId || c.kind !== "shotField"))
    reasons.push("outside_shot");

  const i = proposed.shots.findIndex((s) => s.id === shotId);
  const before = base.shots.find((s) => s.id === shotId);
  const after = proposed.shots[i];
  if (before && after) {
    const total = (spec: TaskSpec) => spec.shots.reduce((a, s) => a + s.durationSec, 0);
    if (
      before.durationSec !== after.durationSec &&
      Math.abs(total(proposed) - proposed.deliverable.totalDurationSec) > 0.05
    )
      reasons.push("total_length");
    if (before.stage !== after.stage) reasons.push("stage");
    if (before.continuesPrevious !== after.continuesPrevious) reasons.push("continuity");
    const prev = proposed.shots[i - 1];
    const next = proposed.shots[i + 1];
    if (after.continuesPrevious && prev && prev.movement.endFraming !== after.movement.startFraming)
      reasons.push("handover_in");
    if (next?.continuesPrevious && after.movement.endFraming !== next.movement.startFraming)
      reasons.push("handover_out");
  }
  return { affects: reasons.length > 0, reasons };
}
