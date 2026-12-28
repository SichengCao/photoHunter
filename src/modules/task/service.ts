import type * as z from "zod";
import { AppError } from "@/lib/errors";
import type { AiLogger } from "@/modules/ai/logger";
import { BufferingAiLogger } from "@/modules/ai/logger";
import type { AiService, PlanContext, SafetyOutput } from "@/modules/ai/service";
import type { StreetViewResult } from "@/modules/location/google";
import { cameraChecks, checksForPrompt } from "@/modules/storyboard/checks";
import { bearingDeg, checkOrientation, compass, distanceM } from "@/modules/storyboard/geo";
import {
  conflictOnConfirm,
  locationForSpec,
  directionSnapshot,
  hasMajorHeadingConflict,
  isNearPlace,
  publishBlockers,
  shootingDirection,
  type DirectionView,
  type PublishBlocker,
} from "./direction";
import { diffSpecs, summarize } from "./diff";
import { ConfirmLocationInput, CreateTaskInput, ResolveLocationInput, detectLang } from "./inputs";
import type { AiCallSummary, GoogleCache, LocationRow, TaskRepo, TaskRow } from "./repo";
import { revision } from "./revision";
import {
  SPEC_SCHEMA_VERSION,
  TaskSpec,
  normalizeSpec,
  specFromInterpretation,
  specWithPlan,
  type InterpretOutput,
} from "./spec";

export interface TaskDeps {
  repo: TaskRepo;
  ai: AiService;
  aiLogger: AiLogger;
  /** Absent when no Google server key is configured. */
  streetView?: (lat: number, lng: number) => Promise<StreetViewResult>;
  now?: () => Date;
}

/** Google content may be cached for 30 days; expire a little early to stay inside that. */
export const GOOGLE_CACHE_TTL_MS = 29 * 24 * 60 * 60 * 1000;

export function parseInput<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw);
  if (!r.success) {
    throw new AppError(
      "invalid_input",
      r.error.issues[0]?.message ?? "Invalid input",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

export interface CreatedTask {
  taskId: string;
  spec: TaskSpec;
  safety: SafetyOutput;
}

export async function createTaskFromRequest(deps: TaskDeps, raw: unknown): Promise<CreatedTask> {
  const { requestText } = parseInput(CreateTaskInput, raw);
  const lang = detectLang(requestText);

  // Calls are logged once the task exists, so their rows carry its id.
  const buffer = new BufferingAiLogger();
  const screening = deps.ai.screenRequest(requestText, { logger: buffer });
  const interpreting = deps.ai.interpretRequest(requestText, lang, { logger: buffer });

  // The screen answers in a couple of seconds; a rejected request does not wait for the
  // interpretation (which can be slow on clearly harmful requests). Its log is written when
  // it lands, best effort.
  let safety: SafetyOutput;
  try {
    safety = await screening;
  } catch (e) {
    await Promise.allSettled([interpreting]);
    await buffer.flushTo(deps.aiLogger, null);
    throw e;
  }
  if (safety.verdict === "reject") {
    await buffer.flushTo(deps.aiLogger, null);
    void interpreting.then(
      () => buffer.flushTo(deps.aiLogger, null),
      () => buffer.flushTo(deps.aiLogger, null),
    );
    throw new AppError("safety_rejected", safety.reason, { category: safety.category });
  }

  let interpretation: InterpretOutput;
  try {
    interpretation = await interpreting;
  } catch (e) {
    await buffer.flushTo(deps.aiLogger, null);
    throw e;
  }

  const spec = TaskSpec.parse(specFromInterpretation(interpretation, deps.ai.provider));
  const taskId = await deps.repo.createTaskWithSpec({
    title: spec.title,
    requestText,
    requestLang: lang,
    safetyVerdict: safety.verdict,
    safetyReason: safety.verdict === "review" ? safety.reason : null,
    schemaVersion: SPEC_SCHEMA_VERSION,
    spec,
  });
  await buffer.flushTo(deps.aiLogger, taskId);
  return { taskId, spec, safety };
}

async function loadTask(deps: TaskDeps, taskId: string): Promise<TaskRow> {
  const task = await deps.repo.getTask(taskId);
  if (!task) throw new AppError("not_found", "Task not found.");
  return task;
}

export async function confirmLocation(deps: TaskDeps, taskId: string, raw: unknown): Promise<LocationRow> {
  const input = parseInput(ConfirmLocationInput, raw);
  const task = await loadTask(deps, taskId);
  if (task.status === "archived") throw new AppError("conflict", "This task is archived.");

  const now = (deps.now ?? (() => new Date()))();
  const streetView: StreetViewResult = deps.streetView
    ? await deps.streetView(input.shootLat, input.shootLng)
    : { status: "unknown", reason: "not_configured" };

  const place = input.googlePlace;
  const spec = task.currentSpecVersion ? await currentSpec(deps, task) : null;
  const major = hasMajorHeadingConflict(
    { lat: input.shootLat, lng: input.shootLng },
    input.shootHeadingDeg,
    place,
    checkOrientation(spec?.deliverable.orientation ?? null),
  );
  const near = isNearPlace({ lat: input.shootLat, lng: input.shootLng }, place);
  const hasGoogleContent = place !== null || streetView.status !== "unknown";
  const googleCache: GoogleCache | null = hasGoogleContent
    ? {
        place: place
          ? { displayName: place.displayName, formattedAddress: place.formattedAddress, lat: place.lat, lng: place.lng }
          : null,
        streetView,
      }
    : null;

  const loc = await deps.repo.upsertLocation(taskId, {
    label: input.label,
    shootLat: input.shootLat,
    shootLng: input.shootLng,
    shootHeadingDeg: input.shootHeadingDeg,
    userNotes: input.userNotes,
    googlePlaceId: place?.placeId ?? null,
    googleCache,
    googleCachedUntil: googleCache ? new Date(now.getTime() + GOOGLE_CACHE_TTL_MS).toISOString() : null,
    headingConflict: conflictOnConfirm(major, input.acknowledgeHeadingConflict),
    nearPlace: near,
    nearPlaceConfirmedAt: near && input.confirmNearPlace ? now.toISOString() : null,
  });

  // The repository changes the location revision and task status in one transaction.
  return loc;
}

/**
 * Resolves a heading conflict without touching the plan: shots carry no absolute heading,
 * so the stored plan versions stay valid and unchanged.
 */
export async function resolveLocationIssue(deps: TaskDeps, taskId: string, raw: unknown): Promise<LocationRow> {
  const { action } = parseInput(ResolveLocationInput, raw);
  const task = await loadTask(deps, taskId);
  if (task.status === "archived") throw new AppError("conflict", "This task is archived.");
  const stored = await deps.repo.getLocation(taskId);
  const spec = task.currentSpecVersion ? await currentSpec(deps, task) : null;
  const loc = locationForSpec(
    stored ? { ...stored, googleCache: liveGoogleCache(stored, (deps.now ?? (() => new Date()))()) } : null,
    spec,
  );
  if (!loc) throw new AppError("conflict", "Confirm the location first.");
  const now = (deps.now ?? (() => new Date()))();

  if (action === "confirm_position") {
    if (!loc.nearPlace || loc.nearPlaceConfirmedAt) return loc;
    return deps.repo.confirmNearPlace(taskId, loc.revision, now.toISOString());
  }
  if (action === "face_target") {
    const est = shootingDirection(loc, liveGoogleCache(loc, now)).estimatedTargetBearingDeg;
    if (est === null)
      throw new AppError("conflict", "The place's coordinates are no longer available. Confirm the location again.");
    return deps.repo.updateHeading(taskId, loc.revision, {
      shootHeadingDeg: est,
      headingConflict: "none",
      headingConflictResolvedAt: now.toISOString(),
    });
  }
  if (loc.headingConflict !== "unresolved") return loc;
  return deps.repo.updateHeading(taskId, loc.revision, {
    shootHeadingDeg: loc.shootHeadingDeg,
    headingConflict: "acknowledged",
    headingConflictResolvedAt: now.toISOString(),
  });
}

/** Google content past its cache window is treated as absent. */
export function liveGoogleCache(loc: LocationRow, now: Date): GoogleCache | null {
  if (!loc.googleCache || !loc.googleCachedUntil) return null;
  return new Date(loc.googleCachedUntil).getTime() > now.getTime() ? loc.googleCache : null;
}

export async function generatePlan(
  deps: TaskDeps,
  taskId: string,
  expectedVersion?: number,
): Promise<{ version: number; spec: TaskSpec }> {
  const task = await loadTask(deps, taskId);
  if (expectedVersion !== undefined && task.currentSpecVersion !== expectedVersion)
    throw new AppError("conflict", "The plan changed. Reload before generating.", { reason: "version_conflict" });
  if (task.status === "draft") throw new AppError("conflict", "Confirm the location before generating a plan.");
  if (task.status === "archived") throw new AppError("conflict", "This task is archived.");

  const loc = await deps.repo.getLocation(taskId);
  if (!loc) throw new AppError("conflict", "Confirm the location before generating a plan.");
  const current = await currentSpec(deps, task);

  const now = (deps.now ?? (() => new Date()))();
  const cache = liveGoogleCache(loc, now);
  const shoot = { lat: loc.shootLat, lng: loc.shootLng };
  const toTarget = cache?.place
    ? (() => {
        const b = bearingDeg(shoot, cache.place);
        return { bearingDeg: b, compass: compass(b), distanceM: distanceM(shoot, cache.place) };
      })()
    : null;

  const checks = cameraChecks({
    shoot,
    headingDeg: loc.shootHeadingDeg,
    target: cache?.place ?? null,
    orientation: checkOrientation(current.deliverable.orientation),
  });

  const direction = shootingDirection(locationForSpec({ ...loc, googleCache: cache }, current)!, cache);

  const ctx: PlanContext = {
    spec: current,
    direction,
    lang: task.requestLang,
    location: {
      label: loc.label,
      googleName: cache?.place?.displayName ?? null,
      googleAddress: cache?.place?.formattedAddress ?? null,
      shootLat: loc.shootLat,
      shootLng: loc.shootLng,
      shootHeadingDeg: loc.shootHeadingDeg,
      userNotes: loc.userNotes,
      toTarget,
      streetView: cache?.streetView.status ?? "unknown",
    },
    cameraChecks: checksForPrompt(checks),
  };

  const plan = await deps.ai.planShots(ctx, { logger: deps.aiLogger, taskId });
  const spec = TaskSpec.parse(specWithPlan(current, plan, directionSnapshot(direction)));
  const base = task.currentSpecVersion!;
  const version = await deps.repo.addSpecRevision({
    taskId,
    baseVersion: base,
    source: "ai_plan",
    schemaVersion: SPEC_SCHEMA_VERSION,
    spec,
    revision: revision("ai_plan", base, {
      summary: current.shots.length ? summarize(diffSpecs(current, spec)) : `Generated ${spec.shots.length}-shot plan`,
    }),
    locationRevision: loc.revision,
    requireCurrentLocation: true,
  });
  return { version, spec };
}

async function currentSpec(deps: TaskDeps, task: TaskRow): Promise<TaskSpec> {
  if (!task.currentSpecVersion) throw new AppError("conflict", "This task has no spec yet.");
  const row = await deps.repo.getSpecVersion(task.id, task.currentSpecVersion);
  if (!row) throw new AppError("not_found", "Spec version not found.");
  // Older stored versions are upgraded in memory only; the stored JSON is never rewritten.
  const spec = normalizeSpec(row.spec);
  if (!spec) throw new AppError("conflict", `Stored spec v${row.version} matches no known schema version.`);
  return spec;
}

export interface TaskDetail {
  task: TaskRow;
  spec: TaskSpec | null;
  location: (Omit<LocationRow, "googleCache"> & { googleCache: GoogleCache | null }) | null;
  aiCalls: AiCallSummary[];
  direction: DirectionView | null;
  publishBlockers: PublishBlocker[];
  planLocationRevision: number | null;
}

export async function getTaskDetail(deps: TaskDeps, taskId: string): Promise<TaskDetail> {
  const task = await loadTask(deps, taskId);
  const now = (deps.now ?? (() => new Date()))();
  const [spec, loc, aiCalls] = await Promise.all([
    task.currentSpecVersion ? currentSpec(deps, task) : Promise.resolve(null),
    deps.repo.getLocation(taskId),
    deps.repo.listAiCalls(taskId),
  ]);
  const cache = loc ? liveGoogleCache(loc, now) : null;
  const planLocationRevision = task.currentSpecVersion
    ? ((await deps.repo.getSpecVersion(taskId, task.currentSpecVersion))?.locationRevision ?? null)
    : null;
  return {
    task,
    spec,
    location: loc ? { ...loc, googleCache: cache } : null,
    aiCalls,
    direction: loc ? shootingDirection(locationForSpec({ ...loc, googleCache: cache }, spec)!, cache) : null,
    planLocationRevision,
    publishBlockers: publishBlockers(task, spec, loc ? { ...loc, googleCache: cache } : null, planLocationRevision),
  };
}
