import * as z from "zod";
import type { TaskSpec } from "./spec";

export const TASK_STATUSES = ["draft", "location_confirmed", "planned", "archived"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type SpecSource = "ai_interpret" | "ai_plan" | "ai_shot" | "user_edit" | "restore";

export interface TaskRow {
  id: string;
  buyerId: string;
  status: TaskStatus;
  title: string;
  requestText: string;
  requestLang: "en" | "zh";
  difficulty: string | null;
  orientation: string | null;
  totalDurationSec: number | null;
  currentSpecVersion: number | null;
  safetyVerdict: "allow" | "review";
  safetyReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SpecVersionRow {
  id: string;
  taskId: string;
  version: number;
  source: SpecSource;
  schemaVersion: number;
  /** Raw JSONB; read through normalizeSpec before use. */
  spec: unknown;
  /** Raw revision metadata (null before M1); validate with Revision. */
  revision: unknown;
  createdAt: string;
}

export interface SpecVersionSummary {
  version: number;
  source: SpecSource;
  schemaVersion: number;
  revision: unknown;
  createdAt: string;
}

const StreetViewCache = z.discriminatedUnion("status", [
  z.object({ status: z.literal("available"), date: z.string().nullable(), lat: z.number(), lng: z.number() }),
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("unknown"), reason: z.string() }),
]);

/** Google Maps Content kept on a confirmed location for at most 30 days. */
export const GoogleCache = z.object({
  place: z
    .object({ displayName: z.string(), formattedAddress: z.string(), lat: z.number(), lng: z.number() })
    .nullable(),
  streetView: StreetViewCache,
});
export type GoogleCache = z.infer<typeof GoogleCache>;

export type HeadingConflict = "none" | "unresolved" | "acknowledged";

export interface LocationRow {
  id: string;
  taskId: string;
  label: string;
  shootLat: number;
  shootLng: number;
  shootHeadingDeg: number | null;
  userNotes: string | null;
  googlePlaceId: string | null;
  googleCache: GoogleCache | null;
  googleCachedUntil: string | null;
  headingConflict: HeadingConflict;
  headingConflictResolvedAt: string | null;
  nearPlace: boolean;
  nearPlaceConfirmedAt: string | null;
  confirmedAt: string;
}

export interface LocationWrite {
  label: string;
  shootLat: number;
  shootLng: number;
  shootHeadingDeg: number | null;
  userNotes: string | null;
  googlePlaceId: string | null;
  googleCache: GoogleCache | null;
  googleCachedUntil: string | null;
  headingConflict: HeadingConflict;
  nearPlace: boolean;
  nearPlaceConfirmedAt: string | null;
}

export interface AiCallSummary {
  operation: string;
  status: string;
  model: string;
  servedModel: string | null;
  /** Uncached input tokens; total input = inputTokens + cacheReadTokens. */
  inputTokens: number | null;
  cacheReadTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  estimatedCostUsd: number | null;
  latencyMs: number;
  createdAt: string;
}

/**
 * Data access for tasks. Implementations act as the signed-in user; the Supabase one relies
 * on RLS, so rows belonging to other users are simply invisible (null / empty).
 */
export interface TaskRepo {
  createTaskWithSpec(input: {
    title: string;
    requestText: string;
    requestLang: "en" | "zh";
    safetyVerdict: "allow" | "review";
    safetyReason: string | null;
    schemaVersion: number;
    spec: TaskSpec;
  }): Promise<string>;
  addSpecVersion(
    taskId: string,
    source: SpecSource,
    schemaVersion: number,
    spec: TaskSpec,
    status: TaskStatus,
  ): Promise<number>;
  getTask(taskId: string): Promise<TaskRow | null>;
  listTasks(limit: number): Promise<TaskRow[]>;
  setStatus(taskId: string, status: TaskStatus): Promise<void>;
  getSpecVersion(taskId: string, version: number): Promise<SpecVersionRow | null>;
  listSpecVersions(taskId: string): Promise<SpecVersionSummary[]>;
  /**
   * Writes a new version only if baseVersion is still current; otherwise throws a
   * conflict (another tab or editor saved first). The spec JSON is stored as given.
   */
  addSpecRevision(input: {
    taskId: string;
    baseVersion: number;
    source: SpecSource;
    schemaVersion: number;
    spec: unknown;
    revision: unknown;
    status: TaskStatus;
  }): Promise<number>;
  upsertLocation(taskId: string, loc: LocationWrite): Promise<LocationRow>;
  getLocation(taskId: string): Promise<LocationRow | null>;
  /** Changes only the heading fields; the plan stays valid because shots carry no absolute heading. */
  updateHeading(
    taskId: string,
    h: { shootHeadingDeg: number | null; headingConflict: HeadingConflict; headingConflictResolvedAt: string | null },
  ): Promise<LocationRow>;
  /** Records that the buyer confirmed a shooting position near the place point. */
  confirmNearPlace(taskId: string, at: string): Promise<LocationRow>;
  listAiCalls(taskId: string): Promise<AiCallSummary[]>;
}
