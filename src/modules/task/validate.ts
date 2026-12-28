// Validation for edited or AI-proposed specs. Nothing here changes the spec: it reports.
// - error: the spec would be invalid; it cannot be saved until fixed.
// - warning: a rule or an agreed constraint changes; saving needs the buyer's acknowledgement,
//   which is recorded in the revision.
// - info: worth showing, never blocks.
import {
  FRAMINGS,
  framingChangeFits,
  hasAbsoluteDirection,
  isMandatory,
  MAX_MANDATORY_PER_SHOT,
  TaskSpec,
} from "./spec";
import { DIRECTIONS_FOR } from "./edits";

export type Severity = "error" | "warning" | "info";
export type IssueCode =
  | "schema"
  | "no_shots"
  | "direction_mismatch"
  | "framing_rule"
  | "absolute_direction"
  | "stage_missing"
  | "stage_order"
  | "stage_movement"
  | "duration_mismatch"
  | "constraint_changed"
  | "differs_from_original"
  | "mandatory_limit"
  | "technical_protected"
  | "instructions_review";

export interface Issue {
  /** Stable across re-validation of the same problem, so acknowledgements can refer to it. */
  id: string;
  severity: Severity;
  code: IssueCode;
  shotId?: string;
  params?: Record<string, string | number | null>;
}

export interface ValidationContext {
  /** The version the change is based on: its whole-video values and requested order are the agreed constraints. */
  base: TaskSpec | null;
  /** The first interpretation of the buyer's request, for "differs from the original request" notes. */
  original?: TaskSpec | null;
}

/** Whole-video values that are constraints once agreed. */
const CONSTRAINT_FIELDS = ["orientation", "totalDurationSec", "resolution", "frameRate", "colorProfile"] as const;
const DURATION_TOLERANCE = 0.1;

const show = (v: unknown) => (v === null || v === undefined ? null : String(v));

export function validateSpec(spec: TaskSpec, ctx: ValidationContext): Issue[] {
  const issues: Issue[] = [];
  const add = (i: Omit<Issue, "id">, key = "") => issues.push({ ...i, id: `${i.code}:${i.shotId ?? ""}:${key}` });

  if (spec.shots.length === 0) add({ severity: "warning", code: "no_shots" });

  // Per-shot rules (more specific than the schema's messages).
  for (const s of spec.shots) {
    const m = s.movement;
    if (!DIRECTIONS_FOR[m.type].includes(m.direction)) {
      add({
        severity: "error",
        code: "direction_mismatch",
        shotId: s.id,
        params: { type: m.type, direction: m.direction },
      });
    }
    if (!framingChangeFits(m.type, m.startFraming, m.endFraming)) {
      add({
        severity: "error",
        code: "framing_rule",
        shotId: s.id,
        params: { type: m.type, start: m.startFraming, end: m.endFraming },
      });
    }
    const texts = [s.purpose, s.camera.placementNote, ...s.instructions, ...s.acceptance.map((a) => a.text)];
    if (texts.some(hasAbsoluteDirection)) add({ severity: "error", code: "absolute_direction", shotId: s.id });
    const mandatory = s.acceptance.filter((a) => isMandatory(a.category)).length;
    if (mandatory > MAX_MANDATORY_PER_SHOT) {
      add({
        severity: "info",
        code: "mandatory_limit",
        shotId: s.id,
        params: { count: mandatory, limit: MAX_MANDATORY_PER_SHOT },
      });
    }
  }

  // Schema problems not already reported above.
  const parsed = TaskSpec.safeParse(spec);
  if (!parsed.success) {
    for (const z of parsed.error.issues) {
      const path = z.path.join(".");
      if (/movement/.test(path) || /relative to the subject/.test(z.message)) continue;
      add({ severity: "error", code: "schema", params: { path, message: z.message } }, path);
    }
  }

  // The buyer's requested order of actions (agreed in the base version).
  const sequence = ctx.base?.sequence ?? spec.sequence;
  let last = -1;
  for (const s of spec.shots) {
    if (s.stage === null) continue;
    if (s.stage < last) add({ severity: "warning", code: "stage_order", shotId: s.id, params: { stage: s.stage + 1 } });
    last = Math.max(last, s.stage);
    const want = sequence[s.stage]?.movementType;
    if (want && s.movement.type !== want) {
      add(
        {
          severity: "warning",
          code: "stage_movement",
          shotId: s.id,
          params: { stage: s.stage + 1, want, got: s.movement.type },
        },
        String(s.stage),
      );
    }
  }
  sequence.forEach((st, i) => {
    if (!spec.shots.some((s) => s.stage === i)) {
      add(
        { severity: "warning", code: "stage_missing", params: { stage: i + 1, description: st.description } },
        String(i),
      );
    }
  });

  // Shot durations against the requested length.
  const total = Math.round(spec.shots.reduce((a, s) => a + s.durationSec, 0) * 10) / 10;
  const target = spec.deliverable.totalDurationSec;
  if (spec.shots.length && Math.abs(total - target) > target * DURATION_TOLERANCE) {
    add({ severity: "warning", code: "duration_mismatch", params: { total, target } });
  }

  // Changes to agreed whole-video constraints, relative to the base version.
  if (ctx.base) {
    for (const f of CONSTRAINT_FIELDS) {
      const before = ctx.base.deliverable[f];
      const after = spec.deliverable[f];
      if (before !== after)
        add(
          {
            severity: "warning",
            code: "constraint_changed",
            params: { field: f, before: show(before), after: show(after) },
          },
          f,
        );
    }
    if (ctx.base.timeOfDay !== spec.timeOfDay) {
      add(
        {
          severity: "warning",
          code: "constraint_changed",
          params: { field: "timeOfDay", before: ctx.base.timeOfDay, after: spec.timeOfDay },
        },
        "timeOfDay",
      );
    }
    for (const field of ["mustHave", "avoid"] as const) {
      for (const item of ctx.base[field]) {
        if (!spec[field].includes(item)) {
          add(
            { severity: "warning", code: "constraint_changed", params: { field, before: item, after: null } },
            `${field}:${item}`,
          );
        }
      }
    }
  }

  // Instructions are free text: when the move changes but the text does not, it may still
  // describe the old move. The buyer reviews it; it is never rewritten automatically.
  if (ctx.base) {
    const before = new Map(ctx.base.shots.map((s) => [s.id, s]));
    for (const s of spec.shots) {
      const b = before.get(s.id);
      if (!b) continue;
      const moved = b.movement.type !== s.movement.type || b.movement.direction !== s.movement.direction;
      if (moved && JSON.stringify(b.instructions) === JSON.stringify(s.instructions)) {
        add({ severity: "warning", code: "instructions_review", shotId: s.id, params: { from: b.movement.type, to: s.movement.type } });
      }
    }
  }

  // Platform-standard criteria: kept exactly as in the base version for every shot that stays,
  // and never introduced by an edit.
  if (ctx.base) {
    const technical = (sp: TaskSpec) =>
      sp.shots.flatMap((s) =>
        s.acceptance.filter((a) => a.category === "technical_required").map((a) => ({ shotId: s.id, text: a.text })),
      );
    const has = (list: { shotId: string; text: string }[], x: { shotId: string; text: string }) =>
      list.some((y) => y.shotId === x.shotId && y.text === x.text);
    const before = technical(ctx.base);
    const after = technical(spec);
    const kept = new Set(spec.shots.map((s) => s.id));
    for (const x of before) {
      if (kept.has(x.shotId) && !has(after, x))
        add({ severity: "error", code: "technical_protected", shotId: x.shotId, params: { text: x.text } }, x.text);
    }
    for (const x of after) {
      if (!has(before, x))
        add({ severity: "error", code: "technical_protected", shotId: x.shotId, params: { text: x.text } }, x.text);
    }
  }

  // Informational: where the plan now differs from the buyer's first request.
  if (ctx.original) {
    for (const f of CONSTRAINT_FIELDS) {
      const was = ctx.original.deliverable[f];
      if (was !== spec.deliverable[f]) {
        add(
          {
            severity: "info",
            code: "differs_from_original",
            params: { field: f, original: show(was), now: show(spec.deliverable[f]) },
          },
          f,
        );
      }
    }
    if (ctx.original.timeOfDay !== spec.timeOfDay) {
      add(
        {
          severity: "info",
          code: "differs_from_original",
          params: { field: "timeOfDay", original: ctx.original.timeOfDay, now: spec.timeOfDay },
        },
        "timeOfDay",
      );
    }
  }

  return issues;
}

export const blockingErrors = (issues: Issue[]) => issues.filter((i) => i.severity === "error");
export const needsAcknowledgement = (issues: Issue[], acknowledged: string[]) =>
  issues.filter((i) => i.severity === "warning" && !acknowledged.includes(i.id));

/** For the editor: the framing a push or pull could end on to satisfy the rule (shown as a one-click fix, never applied silently). */
export function suggestedEndFraming(type: string, start: (typeof FRAMINGS)[number]): (typeof FRAMINGS)[number] | null {
  const i = FRAMINGS.indexOf(start);
  if (type === "push") return FRAMINGS[i + 1] ?? null;
  if (type === "pull") return FRAMINGS[i - 1] ?? null;
  if (type === "static") return start;
  return null;
}
