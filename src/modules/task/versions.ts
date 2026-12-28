// Saving, listing, comparing and restoring Task Spec versions. Every accepted change, manual
// or AI-proposed, goes through saveRevision and becomes a new immutable version; nothing here
// rewrites an existing version.
import * as z from "zod";
import { AppError } from "@/lib/errors";
import type { SpecVersionSummary, TaskRow } from "./repo";
import { Revision } from "./revision";
import { parseInput, type TaskDeps } from "./service";
import { normalizeSpec, SPEC_SCHEMA_VERSION, TaskSpec } from "./spec";
import { blockingErrors, needsAcknowledgement, validateSpec, type Issue } from "./validate";

export const SaveRevisionInput = z.object({
  baseVersion: z.number().int().positive(),
  spec: z.unknown(),
  revision: Revision,
});

export const RestoreInput = z.object({
  /** The version whose content becomes the new current version. */
  version: z.number().int().positive(),
  baseVersion: z.number().int().positive(),
});

/** Sources a client may save. ai_interpret is written only when a task is created. */
const CLIENT_SOURCES = ["user_edit"] as const; // AI provenance must be issued by the server.

async function loadTask(deps: TaskDeps, taskId: string): Promise<TaskRow> {
  const task = await deps.repo.getTask(taskId);
  if (!task) throw new AppError("not_found", "Task not found.");
  return task;
}

async function specAt(deps: TaskDeps, taskId: string, version: number): Promise<TaskSpec> {
  const row = await deps.repo.getSpecVersion(taskId, version);
  if (!row) throw new AppError("not_found", `Version ${version} not found.`);
  const spec = normalizeSpec(row.spec);
  if (!spec) throw new AppError("conflict", `Stored version ${version} matches no known schema.`);
  return spec;
}

export interface SavedRevision {
  version: number;
  spec: TaskSpec;
  issues: Issue[];
}

export async function saveRevision(deps: TaskDeps, taskId: string, raw: unknown): Promise<SavedRevision> {
  const input = parseInput(SaveRevisionInput, raw);
  const rev = input.revision;
  if (!(CLIENT_SOURCES as readonly string[]).includes(rev.source)) {
    throw new AppError("invalid_input", `Revisions from "${rev.source}" cannot be saved this way.`);
  }
  if (rev.baseVersion !== input.baseVersion)
    throw new AppError("invalid_input", "revision.baseVersion must match baseVersion.");

  const task = await loadTask(deps, taskId);
  if (task.status === "archived") throw new AppError("conflict", "This task is archived.");
  // Fail early with a clear message; the database re-checks atomically when writing.
  if (task.currentSpecVersion !== input.baseVersion) {
    throw new AppError(
      "conflict",
      "This plan was saved elsewhere since you opened it. Reload to see the latest version.",
      {
        reason: "version_conflict",
        current: task.currentSpecVersion,
      },
    );
  }

  const spec = parseInput(TaskSpec, input.spec);
  const [base, original] = await Promise.all([
    specAt(deps, taskId, input.baseVersion),
    deps.repo.getSpecVersion(taskId, 1).then((r) => (r ? normalizeSpec(r.spec) : null)),
  ]);
  const issues = validateSpec(spec, { base, original });

  const errors = blockingErrors(issues);
  if (errors.length)
    throw new AppError("invalid_input", "Fix the highlighted problems before saving.", { issues: errors });
  const unacknowledged = needsAcknowledgement(issues, rev.acknowledgedWarnings);
  if (unacknowledged.length) {
    throw new AppError("conflict", "Some changes need your confirmation before saving.", {
      reason: "needs_acknowledgement",
      issues: unacknowledged,
    });
  }

  const baseRow = await deps.repo.getSpecVersion(taskId, input.baseVersion);
  const version = await deps.repo.addSpecRevision({
    taskId,
    baseVersion: input.baseVersion,
    source: rev.source,
    schemaVersion: SPEC_SCHEMA_VERSION,
    spec,
    revision: rev,
    locationRevision: baseRow?.locationRevision ?? null,
  });
  return { version, spec, issues };
}

/** Restoring = writing the old content again as a new version; the old version stays untouched. */
export async function restoreVersion(
  deps: TaskDeps,
  taskId: string,
  raw: unknown,
): Promise<{ version: number; spec: TaskSpec }> {
  const input = parseInput(RestoreInput, raw);
  const task = await loadTask(deps, taskId);
  if (task.status === "archived") throw new AppError("conflict", "This task is archived.");
  if (task.currentSpecVersion !== input.baseVersion) {
    throw new AppError(
      "conflict",
      "This plan was saved elsewhere since you opened it. Reload to see the latest version.",
      {
        reason: "version_conflict",
        current: task.currentSpecVersion,
      },
    );
  }
  if (input.version === input.baseVersion) throw new AppError("invalid_input", "That version is already current.");
  const row = await deps.repo.getSpecVersion(taskId, input.version);
  if (!row) throw new AppError("not_found", `Version ${input.version} not found.`);
  const spec = normalizeSpec(row.spec);
  if (!spec) throw new AppError("conflict", `Stored version ${input.version} matches no known schema.`);

  const version = await deps.repo.addSpecRevision({
    taskId,
    baseVersion: input.baseVersion,
    source: "restore",
    // The stored JSON is copied as it was (older versions keep their schema version and are
    // read through normalizeSpec), so a restore never reinterprets old content.
    schemaVersion: row.schemaVersion,
    spec: row.spec,
    revision: {
      source: "restore",
      baseVersion: input.baseVersion,
      summary: `Restored version ${input.version}`,
      instruction: null,
      targetShotId: null,
      acknowledgedWarnings: [],
      restoredFrom: input.version,
    } satisfies Revision,
    locationRevision: row.locationRevision,
  });
  return { version, spec };
}

export interface VersionListItem extends Omit<SpecVersionSummary, "revision"> {
  revision: Revision | null;
}

export async function listVersions(deps: TaskDeps, taskId: string): Promise<VersionListItem[]> {
  await loadTask(deps, taskId);
  const rows = await deps.repo.listSpecVersions(taskId);
  return rows.map((r) => {
    const rev = Revision.safeParse(r.revision);
    return { ...r, revision: rev.success ? rev.data : null };
  });
}

export async function getVersion(
  deps: TaskDeps,
  taskId: string,
  version: number,
): Promise<{ version: number; spec: TaskSpec; revision: Revision | null; current: boolean }> {
  const task = await loadTask(deps, taskId);
  const row = await deps.repo.getSpecVersion(taskId, version);
  if (!row) throw new AppError("not_found", `Version ${version} not found.`);
  const spec = normalizeSpec(row.spec);
  if (!spec) throw new AppError("conflict", `Stored version ${version} matches no known schema.`);
  const rev = Revision.safeParse(row.revision);
  return { version, spec, revision: rev.success ? rev.data : null, current: task.currentSpecVersion === version };
}
