import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import * as z from "zod";
import { AppError } from "@/lib/errors";
import type { AiCallRecord, AiLogger } from "@/modules/ai/logger";
import { consoleLine } from "@/modules/ai/logger";
import { GoogleCache, TASK_STATUSES, type AiCallSummary, type LocationRow, type TaskRepo, type TaskRow } from "./repo";

// Rows are validated at the boundary so the rest of the app can trust their shape.
const num = z.union([z.number(), z.string().transform(Number)]);

const TaskDb = z
  .object({
    id: z.string(),
    buyer_id: z.string(),
    status: z.enum(TASK_STATUSES),
    title: z.string(),
    request_text: z.string(),
    request_lang: z.enum(["en", "zh"]),
    difficulty: z.string().nullable(),
    orientation: z.string().nullable(),
    total_duration_sec: num.nullable(),
    current_spec_version: z.number().nullable(),
    safety_verdict: z.enum(["allow", "review"]),
    safety_reason: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .transform((r): TaskRow => ({
    id: r.id,
    buyerId: r.buyer_id,
    status: r.status,
    title: r.title,
    requestText: r.request_text,
    requestLang: r.request_lang,
    difficulty: r.difficulty,
    orientation: r.orientation,
    totalDurationSec: r.total_duration_sec,
    currentSpecVersion: r.current_spec_version,
    safetyVerdict: r.safety_verdict,
    safetyReason: r.safety_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

const LocationDb = z
  .object({
    id: z.string(),
    task_id: z.string(),
    revision: z.number().int().positive(),
    label: z.string(),
    shoot_lat: z.number(),
    shoot_lng: z.number(),
    shoot_heading_deg: z.number().nullable(),
    user_notes: z.string().nullable(),
    google_place_id: z.string().nullable(),
    google_cache: GoogleCache.nullable().catch(null),
    google_cached_until: z.string().nullable(),
    heading_conflict: z.enum(["none", "unresolved", "acknowledged"]),
    heading_conflict_resolved_at: z.string().nullable(),
    near_place: z.boolean(),
    near_place_confirmed_at: z.string().nullable(),
    confirmed_at: z.string(),
  })
  .transform((r): LocationRow => ({
    id: r.id,
    taskId: r.task_id,
    revision: r.revision,
    label: r.label,
    shootLat: r.shoot_lat,
    shootLng: r.shoot_lng,
    shootHeadingDeg: r.shoot_heading_deg,
    userNotes: r.user_notes,
    googlePlaceId: r.google_place_id,
    googleCache: r.google_cache,
    googleCachedUntil: r.google_cached_until,
    headingConflict: r.heading_conflict,
    headingConflictResolvedAt: r.heading_conflict_resolved_at,
    nearPlace: r.near_place,
    nearPlaceConfirmedAt: r.near_place_confirmed_at,
    confirmedAt: r.confirmed_at,
  }));

const SpecDb = z.object({
  id: z.string(),
  task_id: z.string(),
  version: z.number(),
  source: z.enum(["ai_interpret", "ai_plan", "ai_shot", "user_edit", "restore"]),
  schema_version: z.number(),
  spec: z.unknown(),
  location_revision: z.number().int().positive().nullable(),
  revision: z.unknown().optional(),
  created_at: z.string(),
});

const AiCallDb = z
  .object({
    operation: z.string(),
    status: z.string(),
    model: z.string(),
    served_model: z.string().nullable(),
    input_tokens: z.number().nullable(),
    cache_read_tokens: z.number().nullable(),
    output_tokens: z.number().nullable(),
    reasoning_tokens: z.number().nullable(),
    estimated_cost_usd: num.nullable(),
    latency_ms: z.number(),
    created_at: z.string(),
  })
  .transform((r): AiCallSummary => ({
    operation: r.operation,
    status: r.status,
    model: r.model,
    servedModel: r.served_model,
    inputTokens: r.input_tokens,
    cacheReadTokens: r.cache_read_tokens,
    outputTokens: r.output_tokens,
    reasoningTokens: r.reasoning_tokens,
    estimatedCostUsd: r.estimated_cost_usd,
    latencyMs: r.latency_ms,
    createdAt: r.created_at,
  }));

function fail(e: PostgrestError): never {
  if (e.code === "P0003") {
    throw new AppError(
      "conflict",
      "This plan was saved elsewhere since you opened it. Reload to see the latest version.",
      {
        reason: "version_conflict",
      },
    );
  }
  if (e.code === "P0004") throw new AppError("conflict", "This task is archived.");
  if (e.code === "P0005")
    throw new AppError("conflict", "The location changed. Reload before continuing.", { reason: "location_conflict" });
  // 42501 = insufficient privilege / RLS violation: indistinguishable from "not yours".
  if (e.code === "42501" || e.code === "P0002") throw new AppError("not_found", "Task not found.");
  throw new Error(`Database error ${e.code}: ${e.message}`);
}

const TASK_COLS =
  "id,buyer_id,status,title,request_text,request_lang,difficulty,orientation,total_duration_sec,current_spec_version,safety_verdict,safety_reason,created_at,updated_at";
const LOC_COLS =
  "id,task_id,label,shoot_lat,shoot_lng,shoot_heading_deg,user_notes,google_place_id,google_cache,google_cached_until,heading_conflict,heading_conflict_resolved_at,near_place,near_place_confirmed_at,confirmed_at,revision";

export function supabaseTaskRepo(db: SupabaseClient, writer: () => SupabaseClient, actor: string): TaskRepo {
  return {
    async createTaskWithSpec(i) {
      const { data, error } = await writer().rpc("server_create_task", { p_actor: actor, p_input: i });
      if (error) fail(error);
      return z.string().parse(data);
    },
    async addSpecRevision(i) {
      const { data, error } = await writer().rpc("server_save_revision", { p_actor: actor, p_input: i });
      if (error) fail(error);
      return z.number().parse(data);
    },

    async listSpecVersions(taskId) {
      const { data, error } = await db
        .from("task_spec_versions")
        .select("version,source,schema_version,revision,created_at")
        .eq("task_id", taskId)
        .order("version", { ascending: false });
      if (error) fail(error);
      return z
        .array(
          z.object({
            version: z.number(),
            source: z.enum(["ai_interpret", "ai_plan", "ai_shot", "user_edit", "restore"]),
            schema_version: z.number(),
            revision: z.unknown().optional(),
            created_at: z.string(),
          }),
        )
        .parse(data)
        .map((r) => ({
          version: r.version,
          source: r.source,
          schemaVersion: r.schema_version,
          revision: r.revision ?? null,
          createdAt: r.created_at,
        }));
    },

    async getTask(taskId) {
      const { data, error } = await db.from("tasks").select(TASK_COLS).eq("id", taskId).maybeSingle();
      if (error) fail(error);
      return data ? TaskDb.parse(data) : null;
    },

    async listTasks(limit) {
      const { data, error } = await db
        .from("tasks")
        .select(TASK_COLS)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) fail(error);
      return z.array(TaskDb).parse(data);
    },

    async getSpecVersion(taskId, version) {
      const { data, error } = await db
        .from("task_spec_versions")
        .select("id,task_id,version,source,schema_version,spec,revision,location_revision,created_at")
        .eq("task_id", taskId)
        .eq("version", version)
        .maybeSingle();
      if (error) fail(error);
      if (!data) return null;
      const r = SpecDb.parse(data);
      return {
        id: r.id,
        taskId: r.task_id,
        version: r.version,
        source: r.source,
        schemaVersion: r.schema_version,
        spec: r.spec,
        locationRevision: r.location_revision,
        revision: r.revision ?? null,
        createdAt: r.created_at,
      };
    },

    async upsertLocation(taskId, l) {
      const { data, error } = await writer()
        .rpc("server_confirm_location", {
          p_actor: actor,
          p_task: taskId,
          p_location: l,
        })
        .single();
      if (error) fail(error);
      return LocationDb.parse(data);
    },

    async getLocation(taskId) {
      const { data, error } = await db.from("locations").select(LOC_COLS).eq("task_id", taskId).maybeSingle();
      if (error) fail(error);
      return data ? LocationDb.parse(data) : null;
    },

    async updateHeading(taskId, locationRevision, h) {
      const { data, error } = await writer()
        .rpc("server_resolve_location", {
          p_actor: actor,
          p_task: taskId,
          p_revision: locationRevision,
          p_patch: h,
        })
        .single();
      if (error) fail(error);
      return LocationDb.parse(data);
    },
    async confirmNearPlace(taskId, locationRevision, at) {
      const { data, error } = await writer()
        .rpc("server_resolve_location", {
          p_actor: actor,
          p_task: taskId,
          p_revision: locationRevision,
          p_patch: { nearPlaceConfirmedAt: at },
        })
        .single();
      if (error) fail(error);
      return LocationDb.parse(data);
    },

    async listAiCalls(taskId) {
      const { data, error } = await db
        .from("ai_calls")
        .select(
          "operation,status,model,served_model,input_tokens,cache_read_tokens,output_tokens,reasoning_tokens,estimated_cost_usd,latency_ms,created_at",
        )
        .eq("task_id", taskId)
        .order("created_at", { ascending: true });
      if (error) fail(error);
      return z.array(AiCallDb).parse(data);
    },
  };
}

/** Server-only log writes, attributed to the verified user (also copied to the server log). */
export function supabaseAiLogger(writer: () => SupabaseClient, actor: string): AiLogger {
  return {
    async log(r: AiCallRecord) {
      consoleLine(r);
      const { error } = await writer()
        .from("ai_calls")
        .insert({
          user_id: actor,
          task_id: r.taskId,
          operation: r.operation,
          model: r.model,
          served_model: r.servedModel,
          prompt_version: r.promptVersion,
          attempt: r.attempt,
          status: r.status,
          stop_reason: r.stopReason,
          input_tokens: r.inputTokens,
          output_tokens: r.outputTokens,
          cache_read_tokens: r.cacheReadTokens,
          cache_write_tokens: r.cacheWriteTokens,
          reasoning_tokens: r.reasoningTokens,
          estimated_cost_usd: r.estimatedCostUsd,
          latency_ms: Math.round(r.latencyMs),
          request_id: r.requestId,
          error_message: r.errorMessage,
        });
      if (error) throw new Error(`ai_calls insert failed: ${error.message}`);
    },
  };
}
