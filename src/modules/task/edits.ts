// Manual edits as pure functions over the Task Spec, the single source of truth. Each edit
// returns a new spec and never calls the AI. Edits apply exactly what was asked: nothing is
// silently "fixed". Anything that breaks a rule or an agreed constraint is reported by
// validateSpec as an issue for the buyer to resolve or accept.
import type { AcceptanceCategory, MovementParams, Shot, TaskSpec } from "./spec";

/** Platform-standard criteria are protected: the buyer can see them but not edit or remove them. */
export const PROTECTED_CATEGORIES: readonly AcceptanceCategory[] = ["technical_required"];
export const isProtected = (c: AcceptanceCategory) => PROTECTED_CATEGORIES.includes(c);

type Deliverable = TaskSpec["deliverable"];
type EditableShot = Pick<
  Shot,
  "name" | "purpose" | "durationSec" | "lens" | "subjects" | "instructions" | "stage" | "continuesPrevious"
>;

export type SpecEdit =
  | { kind: "setDeliverable"; patch: Partial<Deliverable> }
  | { kind: "setField"; field: "title" | "summary"; value: string }
  | { kind: "setTimeOfDay"; value: TaskSpec["timeOfDay"] }
  | { kind: "setEquipment"; value: TaskSpec["equipment"] }
  | { kind: "setList"; field: "mustHave" | "avoid" | "subjects"; items: string[] }
  | { kind: "addShot"; afterShotId: string | null }
  | { kind: "deleteShot"; shotId: string }
  | { kind: "duplicateShot"; shotId: string }
  | { kind: "moveShot"; shotId: string; toIndex: number }
  | { kind: "updateShot"; shotId: string; patch: Partial<EditableShot> }
  | { kind: "updateMovement"; shotId: string; patch: Partial<MovementParams> }
  | { kind: "setPlacement"; shotId: string; placementNote: string }
  /** Criteria the buyer adds are their own requirements. */
  | { kind: "addCriterion"; shotId: string; text: string }
  | { kind: "updateCriterion"; shotId: string; index: number; text: string }
  | { kind: "deleteCriterion"; shotId: string; index: number }
  /** The buyer approves an AI suggestion: it becomes a mandatory, buyer-confirmed criterion. */
  | { kind: "confirmCriterion"; shotId: string; index: number };

export class EditError extends Error {}

/**
 * A fresh shot id. Ids are never reused within a draft: a shot deleted and a new one added
 * must not share an id, or the diff would show an edit instead of a removal plus an addition.
 */
export function nextShotId(shots: Pick<Shot, "id">[], reserved: Iterable<string> = []): string {
  const used = new Set([...shots.map((s) => s.id), ...reserved]);
  for (let n = 1; n < 100; n++) if (!used.has(`s${n}`)) return `s${n}`;
  throw new EditError("too many shots");
}

/** A new shot starts as a simple static hold; the buyer then shapes it. */
export function blankShot(id: string): Shot {
  return {
    id,
    name: "New shot",
    purpose: "Describe what this shot shows",
    stage: null,
    continuesPrevious: false,
    durationSec: 2,
    lens: "main",
    movement: { type: "static", direction: "none", speed: "slow", startFraming: "wide", endFraming: "wide" },
    camera: { placementNote: "From the shooting position", distanceToSubjectM: null, heightM: null },
    subjects: [],
    instructions: ["Hold the camera steady"],
    acceptance: [{ text: "The intended subject is visible", category: "ai_recommended" }],
  };
}

function shotIndex(spec: TaskSpec, shotId: string): number {
  const i = spec.shots.findIndex((s) => s.id === shotId);
  if (i < 0) throw new EditError(`shot ${shotId} not found`);
  return i;
}

function withShot(spec: TaskSpec, shotId: string, f: (s: Shot) => Shot): TaskSpec {
  const i = shotIndex(spec, shotId);
  const shots = spec.shots.slice();
  shots[i] = f(shots[i]);
  return { ...spec, shots };
}

function criterionAt(s: Shot, index: number) {
  if (index < 0 || index >= s.acceptance.length) throw new EditError(`criterion ${index} not found`);
  return s.acceptance[index];
}

function editableCriterionAt(s: Shot, index: number) {
  const c = criterionAt(s, index);
  if (isProtected(c.category)) throw new EditError("platform technical standard criteria cannot be changed");
  return c;
}

export interface EditOptions {
  /** Ids that new shots must not take (the base version's and earlier drafts' shot ids). */
  reservedIds?: Iterable<string>;
}

export function applyEdit(spec: TaskSpec, e: SpecEdit, opts: EditOptions = {}): TaskSpec {
  const reserved = [...(opts.reservedIds ?? [])];
  switch (e.kind) {
    case "setDeliverable":
      return { ...spec, deliverable: { ...spec.deliverable, ...e.patch } };
    case "setField":
      return { ...spec, [e.field]: e.value };
    case "setTimeOfDay":
      return { ...spec, timeOfDay: e.value };
    case "setEquipment":
      return { ...spec, equipment: e.value };
    case "setList":
      return { ...spec, [e.field]: e.items.map((x) => x.trim()).filter(Boolean) };
    case "addShot": {
      const at = e.afterShotId === null ? spec.shots.length : shotIndex(spec, e.afterShotId) + 1;
      const shots = spec.shots.slice();
      shots.splice(at, 0, blankShot(nextShotId(spec.shots, reserved)));
      return { ...spec, shots };
    }
    case "deleteShot":
      shotIndex(spec, e.shotId);
      return { ...spec, shots: spec.shots.filter((s) => s.id !== e.shotId) };
    case "duplicateShot": {
      const i = shotIndex(spec, e.shotId);
      const copy: Shot = structuredClone(spec.shots[i]);
      copy.id = nextShotId(spec.shots, reserved);
      copy.continuesPrevious = false;
      const shots = spec.shots.slice();
      shots.splice(i + 1, 0, copy);
      return { ...spec, shots };
    }
    case "moveShot": {
      const i = shotIndex(spec, e.shotId);
      const to = Math.max(0, Math.min(spec.shots.length - 1, e.toIndex));
      const shots = spec.shots.slice();
      const [s] = shots.splice(i, 1);
      shots.splice(to, 0, s);
      return { ...spec, shots };
    }
    case "updateShot":
      return withShot(spec, e.shotId, (s) => ({ ...s, ...e.patch }));
    case "updateMovement":
      return withShot(spec, e.shotId, (s) => ({ ...s, movement: { ...s.movement, ...e.patch } }));
    case "setPlacement":
      return withShot(spec, e.shotId, (s) => ({ ...s, camera: { ...s.camera, placementNote: e.placementNote } }));
    case "addCriterion":
      return withShot(spec, e.shotId, (s) => ({
        ...s,
        acceptance: [...s.acceptance, { text: e.text, category: "buyer_explicit" as const }],
      }));
    case "updateCriterion":
      return withShot(spec, e.shotId, (s) => {
        editableCriterionAt(s, e.index);
        return { ...s, acceptance: s.acceptance.map((a, i) => (i === e.index ? { ...a, text: e.text } : a)) };
      });
    case "deleteCriterion":
      return withShot(spec, e.shotId, (s) => {
        editableCriterionAt(s, e.index);
        return { ...s, acceptance: s.acceptance.filter((_, i) => i !== e.index) };
      });
    case "confirmCriterion":
      return withShot(spec, e.shotId, (s) => {
        const c = criterionAt(s, e.index);
        if (c.category !== "ai_recommended") throw new EditError("only AI suggestions can be confirmed");
        return {
          ...s,
          acceptance: s.acceptance.map((a, i) => (i === e.index ? { ...a, category: "buyer_confirmed" as const } : a)),
        };
      });
  }
}

/** Valid direction choices per movement type, for the editor's controls. */
export { ALLOWED_DIRECTIONS as DIRECTIONS_FOR } from "./spec";
