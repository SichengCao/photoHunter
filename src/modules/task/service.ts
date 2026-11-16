import type * as z from "zod";
import { AppError } from "@/lib/errors";
import type { AiLogger } from "@/modules/ai/logger";
import { BufferingAiLogger } from "@/modules/ai/logger";
import type { AiService, PlanContext, SafetyOutput } from "@/modules/ai/service";
import type { StreetViewResult } from "@/modules/location/google";
import { cameraChecks, checksForPrompt } from "@/modules/storyboard/checks";
import { bearingDeg, compass, distanceM } from "@/modules/storyboard/geo";
import { ConfirmLocationInput, CreateTaskInput, detectLang } from "./inputs";
import type { AiCallSummary, GoogleCache, LocationRow, TaskRepo, TaskRow } from "./repo";
import { SPEC_SCHEMA_VERSION, TaskSpec, specFromInterpretation, specWithPlan } from "./spec";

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
  const [screened, interpreted] = await Promise.allSettled([
    deps.ai.screenRequest(requestText, { logger: buffer }),
    deps.ai.interpretRequest(requestText, lang, { logger: buffer }),
  ]);

  if (screened.status === "rejected" || interpreted.status === "rejected") {
    await buffer.flushTo(deps.aiLogger, null);
    throw screened.status === "rejected" ? screened.reason : (interpreted as PromiseRejectedResult).reason;
  }

  const safety = screened.value;
  if (safety.verdict === "reject") {
    await buffer.flushTo(deps.aiLogger, null);
    throw new AppError("safety_rejected", safety.reason, { category: safety.category });
  }

  const spec = TaskSpec.parse(specFromInterpretation(interpreted.value, deps.ai.provider));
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
  });

  // A new location makes any existing plan stale; the buyer regenerates it.
  await deps.repo.setStatus(taskId, "location_confirmed");
  return loc;
}

/** Google content past its cache window is treated as absent. */
export function liveGoogleCache(loc: LocationRow, now: Date): GoogleCache | null {
  if (!loc.googleCache || !loc.googleCachedUntil) return null;
  return new Date(loc.googleCachedUntil).getTime() > now.getTime() ? loc.googleCache : null;
}

export async function generatePlan(deps: TaskDeps, taskId: string): Promise<{ version: number; spec: TaskSpec }> {
  const task = await loadTask(deps, taskId);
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
    orientation: current.deliverable.orientation,
  });

  const ctx: PlanContext = {
    spec: current,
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
  const spec = TaskSpec.parse(specWithPlan(current, plan));
  const version = await deps.repo.addSpecVersion(taskId, "ai_plan", SPEC_SCHEMA_VERSION, spec, "planned");
  return { version, spec };
}

async function currentSpec(deps: TaskDeps, task: TaskRow): Promise<TaskSpec> {
  if (!task.currentSpecVersion) throw new AppError("conflict", "This task has no spec yet.");
  const row = await deps.repo.getSpecVersion(task.id, task.currentSpecVersion);
  if (!row) throw new AppError("not_found", "Spec version not found.");
  const parsed = TaskSpec.safeParse(row.spec);
  if (!parsed.success)
    throw new AppError("conflict", `Stored spec v${row.version} does not match schema v${SPEC_SCHEMA_VERSION}.`);
  return parsed.data;
}

export interface TaskDetail {
  task: TaskRow;
  spec: TaskSpec | null;
  location: (Omit<LocationRow, "googleCache"> & { googleCache: GoogleCache | null }) | null;
  aiCalls: AiCallSummary[];
}

export async function getTaskDetail(deps: TaskDeps, taskId: string): Promise<TaskDetail> {
  const task = await loadTask(deps, taskId);
  const now = (deps.now ?? (() => new Date()))();
  const [spec, loc, aiCalls] = await Promise.all([
    task.currentSpecVersion ? currentSpec(deps, task) : Promise.resolve(null),
    deps.repo.getLocation(taskId),
    deps.repo.listAiCalls(taskId),
  ]);
  return {
    task,
    spec,
    location: loc ? { ...loc, googleCache: liveGoogleCache(loc, now) } : null,
    aiCalls,
  };
}
