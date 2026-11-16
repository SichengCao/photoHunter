import * as z from "zod";

// Task Spec is the contract shared by the AI output, the API, the JSONB column and the UI.
// Stored versions are immutable; bump SPEC_SCHEMA_VERSION on any breaking change.
export const SPEC_SCHEMA_VERSION = 1;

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

export const Deliverable = z.object({
  orientation: z.enum(ORIENTATIONS),
  totalDurationSec: z.number().min(1).max(300).describe("Total length of the finished clip in seconds"),
  resolution: z.enum(["any", "1080p", "4k"]),
  frameRate: z.enum(["any", "24", "25", "30", "60"]),
  colorProfile: z.enum(["standard", "log"]),
});

const ALLOWED_DIRECTIONS: Record<(typeof MOVE_TYPES)[number], readonly (typeof DIRECTIONS)[number][]> = {
  static: ["none"],
  push: ["forward"],
  pull: ["backward"],
  pan: ["left", "right"],
  tilt: ["up", "down"],
  walk: ["forward", "backward", "left", "right"],
  orbit: ["clockwise", "counterclockwise"],
};

export const MovementParams = z
  .object({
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
  })
  .refine((m) => ALLOWED_DIRECTIONS[m.type].includes(m.direction), {
    message: "direction does not match movement type",
    path: ["direction"],
  })
  .refine((m) => framingChangeFits(m.type, m.startFraming, m.endFraming), {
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

export const ShotCamera = z.object({
  placementNote: text(300).describe("Where to stand, in plain words, relative to landmarks"),
  facingBearingDeg: z
    .number()
    .min(0)
    .max(360)
    .nullable()
    .describe("Suggested compass bearing the camera faces; null if unknown"),
  distanceToSubjectM: z.number().min(0).max(2000).nullable(),
  heightM: z.number().min(0).max(30).nullable(),
});

export const Shot = z.object({
  id: z
    .string()
    .regex(/^s\d{1,2}$/)
    .describe("s1, s2, …"),
  name: text(80),
  purpose: text(300),
  durationSec: z.number().min(1).max(60),
  lens: z.enum(LENSES).describe("ultra = 13 mm equivalent, main = 26 mm, tele = 77 mm"),
  movement: MovementParams,
  camera: ShotCamera,
  subjects: z.array(text(80)).max(6),
  instructions: z.array(text(240)).min(1).max(6),
  acceptance: z
    .array(z.object({ text: text(200), required: z.boolean() }))
    .min(1)
    .max(6),
});

export const TaskSpecCore = z.object({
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

/** What the AI returns when planning shots for a confirmed location. */
export const PlanOutput = z
  .object({
    shots: z.array(Shot).min(1).max(12),
    planNotes: z.array(text(240)).max(6),
  })
  .refine((p) => new Set(p.shots.map((s) => s.id)).size === p.shots.length, {
    message: "shot ids must be unique",
    path: ["shots"],
  });

export const SpecProvenance = z.object({
  /** AI provider that produced the spec; the exact model is in ai_calls. */
  generatedBy: z.enum(["openai", "anthropic"]),
  /** Camera positions, bearings and distances are AI suggestions, not verified facts. */
  cameraParams: z.literal("ai_suggestion_unverified"),
});

export const TaskSpec = TaskSpecCore.extend({
  schemaVersion: z.literal(SPEC_SCHEMA_VERSION),
  locationQuery: z.string().max(200).nullable(),
  ambiguities: z.array(z.string().max(200)).max(5),
  shots: z.array(Shot).max(12),
  planNotes: z.array(z.string().max(240)).max(6),
  provenance: SpecProvenance,
});

export type MovementParams = z.infer<typeof MovementParams>;
export type Shot = z.infer<typeof Shot>;
export type TaskSpecCore = z.infer<typeof TaskSpecCore>;
export type InterpretOutput = z.infer<typeof InterpretOutput>;
export type PlanOutput = z.infer<typeof PlanOutput>;
export type TaskSpec = z.infer<typeof TaskSpec>;

export function specFromInterpretation(out: InterpretOutput, generatedBy: "openai" | "anthropic"): TaskSpec {
  return {
    ...out.spec,
    schemaVersion: SPEC_SCHEMA_VERSION,
    locationQuery: out.locationQuery,
    ambiguities: out.ambiguities,
    shots: [],
    planNotes: [],
    provenance: { generatedBy, cameraParams: "ai_suggestion_unverified" },
  };
}

export function specWithPlan(prev: TaskSpec, plan: PlanOutput): TaskSpec {
  return { ...prev, shots: plan.shots, planNotes: plan.planNotes };
}
