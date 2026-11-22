import * as z from "zod";

// Task Spec is the contract shared by the AI output, the API, the JSONB column and the UI.
// Stored versions are immutable; bump SPEC_SCHEMA_VERSION on any breaking change.
export const SPEC_SCHEMA_VERSION = 3;
// v1 and v2 are still read for display; stored versions are never rewritten.

export const ORIENTATIONS = ["vertical", "horizontal", "square"] as const;
// "daytime" keeps a buyer's broad "during the day" instead of narrowing it to a specific slot.
export const TIMES_OF_DAY = [
  "any",
  "daytime",
  "morning",
  "midday",
  "afternoon",
  "golden_hour",
  "blue_hour",
  "night",
] as const;
export const EQUIPMENT = ["phone_ok", "gimbal", "pro_camera"] as const;
export const TIERS = ["T1", "T2", "T3", "T4"] as const;
/** Ordered from loosest to tightest. */
export const FRAMINGS = ["extreme_wide", "wide", "medium", "close", "detail"] as const;
export const LENSES = ["ultra", "main", "tele"] as const;
export const MOVE_TYPES = ["static", "push", "pull", "pan", "tilt", "walk", "orbit"] as const;
export const DIRECTIONS = [
  "none",
  "left",
  "right",
  "up",
  "down",
  "forward",
  "backward",
  "clockwise",
  "counterclockwise",
] as const;
export const SPEEDS = ["slow", "medium", "fast"] as const;

const text = (max: number) => z.string().trim().min(1).max(max);

// null = the buyer did not specify it. Unspecified values are kept, never silently defaulted.
export const Deliverable = z.object({
  orientation: z.enum(ORIENTATIONS).nullable().describe("null if the buyer did not state an orientation"),
  totalDurationSec: z.number().min(1).max(300).describe("Total length of the finished clip in seconds"),
  resolution: z.enum(["any", "1080p", "4k"]),
  frameRate: z.enum(["any", "24", "25", "30", "60"]),
  colorProfile: z
    .enum(["standard", "log"])
    .nullable()
    .describe("log only if the buyer asks for Log or for footage to grade; null if not mentioned"),
});

/** Legacy deliverable (v1, v2): orientation and color profile were always set. */
const DeliverableLegacy = Deliverable.extend({
  orientation: z.enum(ORIENTATIONS),
  colorProfile: z.enum(["standard", "log"]),
});

export const ALLOWED_DIRECTIONS: Record<(typeof MOVE_TYPES)[number], readonly (typeof DIRECTIONS)[number][]> = {
  static: ["none"],
  push: ["forward"],
  pull: ["backward"],
  pan: ["left", "right"],
  tilt: ["up", "down"],
  walk: ["forward", "backward", "left", "right"],
  orbit: ["clockwise", "counterclockwise"],
};

const MovementFields = z.object({
  type: z.enum(MOVE_TYPES),
  direction: z
    .enum(DIRECTIONS)
    .describe(
      "static: none; push: forward; pull: backward; pan: left|right; tilt: up|down; walk: forward|backward|left|right; orbit: clockwise|counterclockwise",
    ),
  speed: z.enum(SPEEDS),
  startFraming: z.enum(FRAMINGS),
  endFraming: z
    .enum(FRAMINGS)
    .describe("push must end tighter than it starts, pull looser; static keeps the same framing"),
});

const directionFits = (m: z.infer<typeof MovementFields>) => ALLOWED_DIRECTIONS[m.type].includes(m.direction);

/** v1 movement rules, used only to read stored v1 specs. */
const MovementParamsV1 = MovementFields.refine(directionFits, { message: "direction does not match movement type" });

export const MovementParams = MovementFields.refine(directionFits, {
  message: "direction does not match movement type",
  path: ["direction"],
}).refine((m) => framingChangeFits(m.type, m.startFraming, m.endFraming), {
  message: "push must end tighter than it starts, pull looser, static unchanged",
  path: ["endFraming"],
});

/** A push that ends at the same framing it started with is not a push. */
export function framingChangeFits(
  type: (typeof MOVE_TYPES)[number],
  start: (typeof FRAMINGS)[number],
  end: (typeof FRAMINGS)[number],
): boolean {
  const delta = FRAMINGS.indexOf(end) - FRAMINGS.indexOf(start);
  if (type === "push") return delta > 0;
  if (type === "pull") return delta < 0;
  if (type === "static") return delta === 0;
  return true;
}

// Absolute directions (degrees, compass headings) are not allowed in shot text: the
// shooting direction is decided once, deterministically, from the buyer's heading and the
// estimated target bearing (see ShootingDirection and service.shootingDirection).
const ABSOLUTE_DIRECTION = [
  /\d{1,3}(?:\.\d+)?\s*°/,
  /\b(?:face|facing|faces|point|pointing|aim|aiming|turn|turning|head|heading)\s+(?:due\s+)?(?:north|south|east|west|northeast|northwest|southeast|southwest|[NSEW]{1,3})\b/i,
  /\bbearing\b/i,
  /(?:朝|面向|面朝|对着|朝向)\s*(?:正)?[东南西北]/,
];
export const hasAbsoluteDirection = (t: string) => ABSOLUTE_DIRECTION.some((re) => re.test(t));
const noAbsoluteDirection = (max: number) =>
  text(max).refine((t) => !hasAbsoluteDirection(t), {
    message: "use directions relative to the subject or landmarks, not degrees or compass headings",
  });

export const ShotCamera = z.object({
  placementNote: noAbsoluteDirection(300).describe(
    "Where to stand, relative to the buyer's shooting position, the subject or landmarks. No degrees or compass headings.",
  ),
  distanceToSubjectM: z.number().min(0).max(2000).nullable(),
  heightM: z.number().min(0).max(30).nullable(),
});

/**
 * Where an acceptance criterion comes from. Only the first three are mandatory:
 * - buyer_explicit: restates something the buyer asked for
 * - buyer_confirmed: a suggestion the buyer explicitly approved (set by the buyer, never by the AI)
 * - technical_required: restates an item of the published platform technical standard
 * - ai_recommended: a craft suggestion; always optional
 * legacy_required only appears when reading v1/v2 specs, which did not record a source.
 */
export const ACCEPTANCE_CATEGORIES = [
  "buyer_explicit",
  "buyer_confirmed",
  "technical_required",
  "ai_recommended",
  "legacy_required",
] as const;
export const AI_ACCEPTANCE_CATEGORIES = ["buyer_explicit", "technical_required", "ai_recommended"] as const;
export type AcceptanceCategory = (typeof ACCEPTANCE_CATEGORIES)[number];
export const isMandatory = (c: AcceptanceCategory) => c !== "ai_recommended";
/** Keeps mandatory checklists short; more than this per shot usually means bundled or invented requirements. */
export const MAX_MANDATORY_PER_SHOT = 4;

const criterion = <C extends readonly [string, ...string[]]>(categories: C) =>
  z.object({ text: noAbsoluteDirection(200), category: z.enum(categories) });

const shotFields = {
  id: z
    .string()
    .regex(/^s\d{1,2}$/)
    .describe("s1, s2, …"),
  name: text(80),
  purpose: noAbsoluteDirection(300),
  /** Which buyer-requested stage this shot carries out (index into TaskSpec.sequence). */
  stage: z
    .number()
    .int()
    .min(0)
    .max(7)
    .nullable()
    .describe("Index of the requested stage this shot carries out, or null"),
  continuesPrevious: z.boolean().describe("True if filmed in the same continuous take as the previous shot"),
  durationSec: z.number().min(1).max(60),
  lens: z.enum(LENSES).describe("ultra = 13 mm equivalent, main = 26 mm, tele = 77 mm"),
  movement: MovementParams,
  camera: ShotCamera,
  subjects: z.array(text(80)).max(6),
  instructions: z.array(noAbsoluteDirection(240)).min(1).max(6),
};

const mandatoryWithinLimit = (acc: { category: string }[]) =>
  acc.filter((a) => isMandatory(a.category as AcceptanceCategory)).length <= MAX_MANDATORY_PER_SHOT;

/** A shot as the AI may write it: it cannot claim buyer confirmation. */
export const PlannedShot = z.object({
  ...shotFields,
  acceptance: z
    .array(criterion(AI_ACCEPTANCE_CATEGORIES))
    .min(1)
    .max(6)
    .refine(mandatoryWithinLimit, { message: `at most ${MAX_MANDATORY_PER_SHOT} mandatory criteria per shot` }),
});

/** A shot as stored (after buyer edits, criteria may be buyer_confirmed). */
export const Shot = z.object({
  ...shotFields,
  acceptance: z.array(criterion(ACCEPTANCE_CATEGORIES)).min(1).max(8),
});

/** An action the buyer explicitly asked for in order ("first…, then…"). */
export const RequestedStage = z.object({
  description: text(160),
  movementType: z
    .enum(MOVE_TYPES)
    .nullable()
    .describe("The movement this stage asks for, if stated or clearly implied (a stable wide opening is static)"),
});

const CoreFields = {
  title: text(160),
  summary: text(600),
  deliverable: Deliverable,
  timeOfDay: z.enum(TIMES_OF_DAY),
  subjects: z.array(text(80)).max(10),
  mustHave: z.array(text(200)).max(10),
  avoid: z.array(text(200)).max(10),
  equipment: z.enum(EQUIPMENT),
  difficulty: z.enum(TIERS),
  difficultyReason: text(300),
};

export const TaskSpecCore = z.object({
  ...CoreFields,
  sequence: z
    .array(RequestedStage)
    .max(8)
    .describe("Sequential actions the buyer explicitly asked for, in order. Empty if the buyer described no order."),
});

/** What the AI returns when interpreting a free-text request. */
export const InterpretOutput = z.object({
  locationQuery: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .describe("The place exactly as the buyer described it, suitable for a map search; null if none given"),
  locationIsSpecific: z.boolean().describe("True if it names one identifiable place, not an area or a vague type"),
  spec: TaskSpecCore,
  ambiguities: z.array(text(200)).max(5).describe("Questions the buyer should answer; empty if the request is clear"),
});

const PlanFields = z.object({
  shots: z.array(PlannedShot).min(1).max(12),
  planNotes: z.array(text(240)).max(6),
});

/** Every requested stage must be carried out, in order, by a shot of the requested movement. */
type StagedShot = Pick<Shot, "id" | "stage" | "movement">;

export function stageProblems(shots: StagedShot[], sequence: z.infer<typeof RequestedStage>[]): string[] {
  const problems: string[] = [];
  if (new Set(shots.map((s) => s.id)).size !== shots.length) problems.push("shot ids must be unique");
  let last = -1;
  for (const s of shots) {
    if (s.stage === null) continue;
    if (s.stage >= sequence.length) problems.push(`${s.id}: stage ${s.stage} does not exist`);
    if (s.stage < last) problems.push(`${s.id}: stages must stay in the requested order`);
    last = Math.max(last, s.stage);
    const want = sequence[s.stage]?.movementType;
    if (want && s.movement.type !== want)
      problems.push(`${s.id}: stage ${s.stage} asks for ${want}, got ${s.movement.type}`);
  }
  sequence.forEach((st, i) => {
    if (!shots.some((s) => s.stage === i)) problems.push(`requested stage ${i} ("${st.description}") has no shot`);
  });
  return problems;
}

/** The plan schema for a given spec: the stage rules depend on that spec's sequence. */
export function planSchemaFor(sequence: z.infer<typeof RequestedStage>[]) {
  return PlanFields.superRefine((p, ctx) => {
    for (const message of stageProblems(p.shots, sequence)) ctx.addIssue({ code: "custom", message, path: ["shots"] });
  });
}

export const PlanOutput = planSchemaFor([]);

export const SpecProvenance = z.object({
  /** AI provider that produced the spec; the exact model is in ai_calls. */
  generatedBy: z.enum(["openai", "anthropic"]),
  /** Camera positions and distances are AI suggestions, not verified facts. */
  cameraParams: z.literal("ai_suggestion_unverified"),
});

export const DIRECTION_STATUSES = ["consistent", "unresolved", "acknowledged", "unknown"] as const;

/** Snapshot of the shooting direction when the plan was generated. Set by code, not by the AI. */
export const ShootingDirection = z.object({
  buyerHeadingDeg: z.number().min(0).lt(360).nullable(),
  /** Estimated from map coordinates; not verified on site. */
  estimatedTargetBearingDeg: z.number().min(0).lt(360).nullable(),
  status: z.enum(DIRECTION_STATUSES),
});

export const TaskSpec = TaskSpecCore.extend({
  schemaVersion: z.literal(SPEC_SCHEMA_VERSION),
  locationQuery: z.string().max(200).nullable(),
  ambiguities: z.array(z.string().max(200)).max(5),
  shots: z.array(Shot).max(12),
  planNotes: z.array(z.string().max(240)).max(6),
  provenance: SpecProvenance,
  direction: ShootingDirection.nullable(),
});

// --- v1 and v2, read-only -----------------------------------------------------------
const LegacyCore = { ...CoreFields, deliverable: DeliverableLegacy };
const legacyCriterion = z.object({ text: z.string(), required: z.boolean() });
const legacyCamera = z.object({
  placementNote: z.string(),
  facingBearingDeg: z.number().nullable().optional(),
  distanceToSubjectM: z.number().nullable(),
  heightM: z.number().nullable(),
});
const LegacyShot = z.object({
  id: z.string(),
  name: z.string(),
  purpose: z.string(),
  stage: z.number().nullable().optional(),
  continuesPrevious: z.boolean().optional(),
  durationSec: z.number(),
  lens: z.enum(LENSES),
  movement: MovementParamsV1,
  camera: legacyCamera,
  subjects: z.array(z.string()),
  instructions: z.array(z.string()),
  acceptance: z.array(legacyCriterion),
});
const TaskSpecLegacy = z.object({
  ...LegacyCore,
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  sequence: z.array(RequestedStage).optional(),
  locationQuery: z.string().nullable(),
  ambiguities: z.array(z.string()),
  shots: z.array(LegacyShot),
  planNotes: z.array(z.string()),
  provenance: z.object({ generatedBy: z.enum(["openai", "anthropic", "claude"]), cameraParams: z.string() }),
  direction: ShootingDirection.nullable().optional(),
});

export type MovementParams = z.infer<typeof MovementParams>;
export type Shot = z.infer<typeof Shot>;
export type RequestedStage = z.infer<typeof RequestedStage>;
export type TaskSpecCore = z.infer<typeof TaskSpecCore>;
export type InterpretOutput = z.infer<typeof InterpretOutput>;
export type PlanOutput = z.infer<typeof PlanOutput>;
export type ShootingDirection = z.infer<typeof ShootingDirection>;
export type TaskSpec = z.infer<typeof TaskSpec>;

/**
 * Reads any stored spec version into the current shape, in memory only. Older shots lose their
 * per-shot facing (v1; it could contradict the buyer's heading); their criteria had no recorded
 * source, so mandatory ones read as legacy_required. Returns null for unknown shapes.
 */
export function normalizeSpec(raw: unknown): TaskSpec | null {
  const v3 = TaskSpec.safeParse(raw);
  if (v3.success) return v3.data;
  const old = TaskSpecLegacy.safeParse(raw);
  if (!old.success) return null;
  const o = old.data;
  return {
    ...o,
    schemaVersion: SPEC_SCHEMA_VERSION,
    sequence: o.sequence ?? [],
    direction: o.direction ?? null,
    provenance: {
      generatedBy: o.provenance.generatedBy === "claude" ? "anthropic" : o.provenance.generatedBy,
      cameraParams: "ai_suggestion_unverified",
    },
    shots: o.shots.map((sh) => ({
      ...sh,
      stage: sh.stage ?? null,
      continuesPrevious: sh.continuesPrevious ?? false,
      camera: {
        placementNote: sh.camera.placementNote,
        distanceToSubjectM: sh.camera.distanceToSubjectM,
        heightM: sh.camera.heightM,
      },
      acceptance: sh.acceptance.map((a) => ({
        text: a.text,
        category: a.required ? ("legacy_required" as const) : ("ai_recommended" as const),
      })),
    })),
  };
}

export function specFromInterpretation(out: InterpretOutput, generatedBy: "openai" | "anthropic"): TaskSpec {
  return {
    ...out.spec,
    schemaVersion: SPEC_SCHEMA_VERSION,
    locationQuery: out.locationQuery,
    ambiguities: out.ambiguities,
    shots: [],
    planNotes: [],
    provenance: { generatedBy, cameraParams: "ai_suggestion_unverified" },
    direction: null,
  };
}

/** Drops a leading "Required:" / "必需：" the model sometimes adds; the category already says it. */
export function stripCategoryPrefix(text: string): string {
  return (
    text
      .replace(/^\s*(?:required|mandatory|optional|recommended|必需|必须|必要|可选|建议|加分项)\s*[:：]\s*/i, "")
      .trim() || text
  );
}

export function specWithPlan(prev: TaskSpec, plan: PlanOutput, direction: ShootingDirection | null): TaskSpec {
  const shots = plan.shots.map((s) => ({
    ...s,
    acceptance: s.acceptance.map((a) => ({ ...a, text: stripCategoryPrefix(a.text) })),
  }));
  return { ...prev, shots, planNotes: plan.planNotes, direction };
}
