import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import type { AiCallRecord } from "@/modules/ai/logger";
import type { AiService, PlanContext } from "@/modules/ai/service";
import type { LocationRow, SpecVersionRow, TaskRepo, TaskRow } from "@/modules/task/repo";
import {
  resolveLocationIssue,
  confirmLocation,
  createTaskFromRequest,
  generatePlan,
  getTaskDetail,
  GOOGLE_CACHE_TTL_MS,
  type TaskDeps,
} from "@/modules/task/service";
import { TaskSpec } from "@/modules/task/spec";
import { applyEdit } from "@/modules/task/edits";
import { revision } from "@/modules/task/revision";
import { getVersion, listVersions, restoreVersion, saveRevision } from "@/modules/task/versions";
import { interpretFixture, LUCKY_REQUEST, planFixture } from "../fixtures";

// In-memory store shared by all users; each repo sees only its own user's rows, like RLS.
interface Store {
  tasks: TaskRow[];
  specs: SpecVersionRow[];
  locations: (LocationRow & { ownerId: string })[];
}

function memoryRepo(store: Store, userId: string): TaskRepo {
  const mine = (id: string) => store.tasks.find((t) => t.id === id && t.buyerId === userId) ?? null;
  return {
    async createTaskWithSpec(i) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      store.tasks.push({
        id,
        buyerId: userId,
        status: "draft",
        title: i.title,
        requestText: i.requestText,
        requestLang: i.requestLang,
        difficulty: i.spec.difficulty,
        orientation: i.spec.deliverable.orientation,
        totalDurationSec: i.spec.deliverable.totalDurationSec,
        currentSpecVersion: 1,
        safetyVerdict: i.safetyVerdict,
        safetyReason: i.safetyReason,
        createdAt: now,
        updatedAt: now,
      });
      store.specs.push({
        id: crypto.randomUUID(),
        taskId: id,
        version: 1,
        source: "ai_interpret",
        schemaVersion: 1,
        spec: structuredClone(i.spec),
        revision: null,
        locationRevision: null,
        createdAt: now,
      });
      return id;
    },
    getTask: async (id) => structuredClone(mine(id)),
    listTasks: async () => store.tasks.filter((t) => t.buyerId === userId),
    async addSpecRevision(i) {
      const t = mine(i.taskId);
      if (!t) throw new AppError("not_found", "Task not found.");
      if (t.status === "archived") throw new AppError("conflict", "archived");
      if (
        i.requireCurrentLocation &&
        store.locations.find((l) => l.taskId === i.taskId)?.revision !== i.locationRevision
      )
        throw new AppError("conflict", "location changed");
      // Same rule as add_spec_revision: only on top of the current version.
      if (t.currentSpecVersion !== i.baseVersion)
        throw new AppError("conflict", "version conflict", { reason: "version_conflict" });
      const version = Math.max(...store.specs.filter((s) => s.taskId === i.taskId).map((s) => s.version)) + 1;
      store.specs.push({
        id: crypto.randomUUID(),
        taskId: i.taskId,
        version,
        source: i.source,
        schemaVersion: i.schemaVersion,
        spec: structuredClone(i.spec),
        revision: structuredClone(i.revision),
        locationRevision: i.locationRevision,
        createdAt: "",
      });
      t.currentSpecVersion = version;
      const loc = store.locations.find((l) => l.taskId === i.taskId);
      t.status = !loc
        ? "draft"
        : i.locationRevision === loc.revision && (i.spec as TaskSpec).shots.length
          ? "planned"
          : "location_confirmed";
      return version;
    },
    listSpecVersions: async (taskId) =>
      mine(taskId)
        ? store.specs
            .filter((s) => s.taskId === taskId)
            .sort((a, b) => b.version - a.version)
            .map((s) => ({
              version: s.version,
              source: s.source,
              schemaVersion: s.schemaVersion,
              revision: s.revision,
              createdAt: s.createdAt,
            }))
        : [],
    getSpecVersion: async (taskId, v) =>
      mine(taskId) ? (store.specs.find((s) => s.taskId === taskId && s.version === v) ?? null) : null,
    async upsertLocation(taskId, l) {
      if (!mine(taskId)) throw new AppError("not_found", "Task not found.");
      const previous = store.locations.find((x) => x.taskId === taskId);
      mine(taskId)!.status = "location_confirmed";
      store.locations = store.locations.filter((x) => x.taskId !== taskId);
      const row = {
        id: crypto.randomUUID(),
        taskId,
        ownerId: userId,
        revision: (previous?.revision ?? 0) + 1,
        confirmedAt: new Date().toISOString(),
        headingConflictResolvedAt: null,
        ...l,
      };
      store.locations.push(row);
      return row;
    },
    getLocation: async (taskId) => store.locations.find((l) => l.taskId === taskId && l.ownerId === userId) ?? null,
    async updateHeading(taskId, _revision, h) {
      const row = store.locations.find((l) => l.taskId === taskId && l.ownerId === userId);
      if (!row) throw new AppError("not_found", "Location not found.");
      Object.assign(row, h);
      return row;
    },
    async confirmNearPlace(taskId, _revision, at) {
      const row = store.locations.find((l) => l.taskId === taskId && l.ownerId === userId);
      if (!row) throw new AppError("not_found", "Location not found.");
      row.nearPlaceConfirmedAt = at;
      return row;
    },
    listAiCalls: async () => [],
  };
}

function fakeAi(over: Partial<AiService> = {}): AiService & { planInputs: PlanContext[] } {
  const planInputs: PlanContext[] = [];
  return {
    provider: "openai",
    planInputs,
    screenRequest: async (_t, ctx) => {
      await ctx.logger.log(rec("screen_request"));
      return { verdict: "allow", category: "none", reason: "ok" };
    },
    interpretRequest: async (_t, _l, ctx) => {
      await ctx.logger.log(rec("interpret_request"));
      return interpretFixture();
    },
    planShots: async (input, ctx) => {
      planInputs.push(input);
      await ctx.logger.log(rec("plan_shots", ctx.taskId ?? null));
      return planFixture();
    },
    ...over,
  };
}

const rec = (operation: AiCallRecord["operation"], taskId: string | null = null): AiCallRecord => ({
  operation,
  model: "m",
  servedModel: "m",
  promptVersion: "v",
  attempt: 1,
  status: "ok",
  stopReason: "end_turn",
  inputTokens: 1,
  outputTokens: 1,
  reasoningTokens: null,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  estimatedCostUsd: 0,
  latencyMs: 1,
  requestId: null,
  errorMessage: null,
  taskId,
});

const NOW = new Date("2026-11-15T12:00:00Z");
const LUCKY = {
  placeId: "ChIJlucky",
  displayName: "Lucky Apartments",
  formattedAddress: "773 W Johnson St, Madison, WI",
  lat: 43.0723,
  lng: -89.3995,
};
// ~45 m south of the place
const SHOOT = { label: "Lucky", shootLat: 43.0719, shootLng: -89.3995 };

let store: Store;
let logged: AiCallRecord[];
const deps = (userId: string, over: Partial<TaskDeps> = {}): TaskDeps => ({
  repo: memoryRepo(store, userId),
  ai: fakeAi(),
  aiLogger: { log: async (r) => void logged.push(r) },
  now: () => NOW,
  ...over,
});

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof AppError ? e.code : `other:${String(e)}`;
  }
}

beforeEach(() => {
  store = { tasks: [], specs: [], locations: [] };
  logged = [];
});

describe("createTaskFromRequest", () => {
  it("stores spec v1 and logs both AI calls with the new task id", async () => {
    const r = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    expect(store.tasks).toHaveLength(1);
    expect(store.specs[0].version).toBe(1);
    expect(TaskSpec.parse(store.specs[0].spec).locationQuery).toBe("Lucky Apartments, Madison, WI");
    expect(logged.map((l) => [l.operation, l.taskId])).toEqual([
      ["screen_request", r.taskId],
      ["interpret_request", r.taskId],
    ]);
  });

  it("rejects invalid input before calling the AI", async () => {
    expect(await codeOf(createTaskFromRequest(deps("alice"), { requestText: "hi" }))).toBe("invalid_input");
    expect(await codeOf(createTaskFromRequest(deps("alice"), "not an object"))).toBe("invalid_input");
    expect(logged).toHaveLength(0);
    expect(store.tasks).toHaveLength(0);
  });

  it("stores nothing for a request the safety screen rejects, but still logs the calls", async () => {
    const ai = fakeAi({
      screenRequest: async (_t, ctx) => {
        await ctx.logger.log(rec("screen_request"));
        return { verdict: "reject", category: "private_individual", reason: "Targets a private person." };
      },
    });
    expect(
      await codeOf(
        createTaskFromRequest(deps("alice", { ai }), { requestText: "Follow my neighbour around Venice Beach" }),
      ),
    ).toBe("safety_rejected");
    expect(store.tasks).toHaveLength(0);
    expect(logged.map((l) => l.taskId)).toEqual([null, null]);
  });

  it("returns a safety rejection without waiting for a slow interpretation", async () => {
    let interpretFinished = false;
    const ai = fakeAi({
      screenRequest: async () => ({ verdict: "reject", category: "privacy_intrusion", reason: "Films into a window." }),
      // Never resolves within the test: the 2026-11-16 eval saw this step stall to its deadline.
      interpretRequest: () =>
        new Promise((resolve) =>
          setTimeout(() => {
            interpretFinished = true;
            resolve(interpretFixture());
          }, 60_000),
        ),
    });
    const started = Date.now();
    expect(
      await codeOf(createTaskFromRequest(deps("alice", { ai }), { requestText: "Film my ex's window at night" })),
    ).toBe("safety_rejected");
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(interpretFinished).toBe(false);
    expect(store.tasks).toHaveLength(0);
  });

  it("keeps a review verdict on the task", async () => {
    const ai = fakeAi({
      screenRequest: async () => ({ verdict: "review", category: "private_residence", reason: "A private home." }),
    });
    await createTaskFromRequest(deps("alice", { ai }), { requestText: LUCKY_REQUEST });
    expect(store.tasks[0]).toMatchObject({ safetyVerdict: "review", safetyReason: "A private home." });
  });

  it("creates no task when the AI times out", async () => {
    const ai = fakeAi({
      interpretRequest: async (_t, _l, ctx) => {
        await ctx.logger.log({ ...rec("interpret_request"), status: "timeout" });
        throw new AppError("ai_timeout", "slow");
      },
    });
    expect(await codeOf(createTaskFromRequest(deps("alice", { ai }), { requestText: LUCKY_REQUEST }))).toBe(
      "ai_timeout",
    );
    expect(store.tasks).toHaveLength(0);
    expect(logged.some((l) => l.status === "timeout")).toBe(true);
  });
});

describe("location and planning", () => {
  it("requires a confirmed location before planning", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    expect(await codeOf(generatePlan(deps("alice"), taskId))).toBe("conflict");
  });

  it("works without Street View or Google data (manual position)", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    const loc = await confirmLocation(deps("alice"), taskId, SHOOT);
    expect(loc.googleCache).toBeNull();
    expect(loc.googleCachedUntil).toBeNull();

    const ai = fakeAi();
    const { version } = await generatePlan(deps("alice", { ai }), taskId);
    expect(version).toBe(2);
    expect(ai.planInputs[0].location.toTarget).toBeNull();
    expect(ai.planInputs[0].location.streetView).toBe("unknown");
  });

  it("keeps Google content in an expiring cache and uses it for the bearing to the target", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    const loc = await confirmLocation(deps("alice", { streetView: async () => ({ status: "none" }) }), taskId, {
      ...SHOOT,
      googlePlace: LUCKY,
    });
    expect(loc.googlePlaceId).toBe("ChIJlucky");
    const until = new Date(loc.googleCachedUntil!).getTime();
    expect(until - NOW.getTime()).toBe(GOOGLE_CACHE_TTL_MS);
    expect(until - NOW.getTime()).toBeLessThan(30 * 24 * 3600 * 1000);

    const ai = fakeAi();
    await generatePlan(deps("alice", { ai }), taskId);
    const tt = ai.planInputs[0].location.toTarget!;
    expect(tt.compass).toBe("N");
    expect(tt.distanceM).toBeGreaterThan(30);
    expect(tt.distanceM).toBeLessThan(60);
    expect(ai.planInputs[0].location.streetView).toBe("none");
  });

  it("passes the deterministic heading conflict to the planner as an estimate", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    // The 2026-11-15 run: ~11 m north of the place point, facing north (away from it).
    await confirmLocation(deps("alice"), taskId, {
      label: "Lucky",
      shootLat: 43.073041,
      shootLng: -89.398318,
      shootHeadingDeg: 0,
      googlePlace: { ...LUCKY, lat: 43.0729455, lng: -89.398334 },
    });
    const ai = fakeAi();
    await generatePlan(deps("alice", { ai }), taskId);
    const checks = ai.planInputs[0].cameraChecks.join("\n");
    expect(checks).toMatch(/CONFLICT \(estimate\)/);
    expect(checks).toMatch(/close/);
    // The stored shooting position is exactly what the buyer chose; nothing was moved.
    const loc = await deps("alice").repo.getLocation(taskId);
    expect([loc?.shootLat, loc?.shootLng, loc?.shootHeadingDeg]).toEqual([43.073041, -89.398318, 0]);
  });

  it("ignores Google content after the cache window", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, { ...SHOOT, googlePlace: LUCKY });
    const later = new Date(NOW.getTime() + 31 * 24 * 3600 * 1000);
    const ai = fakeAi();
    await generatePlan(deps("alice", { ai, now: () => later }), taskId);
    expect(ai.planInputs[0].location.googleName).toBeNull();
    expect(ai.planInputs[0].location.toTarget).toBeNull();
    const detail = await getTaskDetail(deps("alice", { now: () => later }), taskId);
    expect(detail.location?.googleCache).toBeNull();
    expect(detail.location?.googlePlaceId).toBe("ChIJlucky"); // place IDs may be kept
  });

  it("adds a new spec version and leaves the earlier one unchanged", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, SHOOT);
    await generatePlan(deps("alice"), taskId);
    const v1 = TaskSpec.parse(store.specs.find((s) => s.version === 1)!.spec);
    const v2 = TaskSpec.parse(store.specs.find((s) => s.version === 2)!.spec);
    expect(v1.shots).toHaveLength(0);
    expect(v2.shots).toHaveLength(3);
    const detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.task.status).toBe("planned");
    expect(detail.spec?.shots).toHaveLength(3);
  });
});

describe("shooting direction conflict (2026-11-15 Lucky regression)", () => {
  // ~11 m north of the place point, facing north: the place is behind the camera.
  const CONFLICT = {
    label: "Lucky",
    shootLat: 43.073041,
    shootLng: -89.398318,
    shootHeadingDeg: 0,
    googlePlace: { ...LUCKY, lat: 43.0729455, lng: -89.398334 },
  };

  async function planned(input: Record<string, unknown> = CONFLICT) {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, input);
    const ai = fakeAi();
    await generatePlan(deps("alice", { ai }), taskId);
    return { taskId, ai };
  }

  it("stores a major conflict as unresolved and plans without choosing a direction", async () => {
    const { taskId, ai } = await planned();
    const d = ai.planInputs[0].direction;
    expect(d.status).toBe("unresolved");
    expect(d.buyerHeadingDeg).toBe(0);
    expect(d.estimatedTargetBearingDeg).toBe(187);
    expect(d.actionableHeadingDeg).toBeNull();

    const detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.spec?.direction).toEqual({
      buyerHeadingDeg: 0,
      estimatedTargetBearingDeg: 187,
      status: "unresolved",
    });
    expect(detail.direction?.actionableHeadingDeg).toBeNull();
    // Drafts and preliminary plans are allowed; only publishing is blocked.
    expect(detail.task.status).toBe("planned");
    expect(detail.spec?.shots.length).toBeGreaterThan(0);
    expect(detail.publishBlockers).toEqual(["heading_unresolved"]);
  });

  it("keeps the buyer heading and the target estimate as separate values, and never moves the camera", async () => {
    const { taskId } = await planned();
    const loc = await deps("alice").repo.getLocation(taskId);
    expect([loc?.shootLat, loc?.shootLng, loc?.shootHeadingDeg, loc?.headingConflict]).toEqual([
      43.073041,
      -89.398318,
      0,
      "unresolved",
    ]);
  });

  it("unblocks publishing when the buyer acknowledges, keeping their heading", async () => {
    const { taskId } = await planned();
    const versionsBefore = JSON.stringify(store.specs);
    await resolveLocationIssue(deps("alice"), taskId, { action: "acknowledge" });
    const detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.direction).toMatchObject({
      status: "acknowledged",
      actionableHeadingDeg: 0,
      actionableSource: "buyer",
    });
    expect(detail.publishBlockers).toEqual([]);
    expect(JSON.stringify(store.specs)).toBe(versionsBefore); // no spec version rewritten
    expect(detail.task.status).toBe("planned"); // the plan stays valid
  });

  it("unblocks publishing when the buyer chooses to face the place", async () => {
    const { taskId } = await planned();
    await resolveLocationIssue(deps("alice"), taskId, { action: "face_target" });
    const detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.location?.shootHeadingDeg).toBe(187);
    expect(detail.direction).toMatchObject({
      status: "consistent",
      actionableHeadingDeg: 187,
      actionableSource: "buyer",
    });
    expect(detail.publishBlockers).toEqual([]);
  });

  it("records an acknowledgement given while confirming the location", async () => {
    const { taskId, ai } = await planned({ ...CONFLICT, acknowledgeHeadingConflict: true });
    expect(ai.planInputs[0].direction).toMatchObject({ status: "acknowledged", actionableHeadingDeg: 0 });
    expect((await getTaskDetail(deps("alice"), taskId)).publishBlockers).toEqual([]);
  });

  it("does not flag a heading that faces the place", async () => {
    const { taskId } = await planned({ ...CONFLICT, shootHeadingDeg: 187 });
    const detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.location?.headingConflict).toBe("none");
    expect(detail.publishBlockers).toEqual([]);
  });

  it("rejects an unknown resolution action and needs a location first", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    expect(await codeOf(resolveLocationIssue(deps("alice"), taskId, { action: "teleport" }))).toBe("invalid_input");
    expect(await codeOf(resolveLocationIssue(deps("alice"), taskId, { action: "acknowledge" }))).toBe("conflict");
    expect(await codeOf(resolveLocationIssue(deps("bob"), taskId, { action: "acknowledge" }))).toBe("not_found");
  });
});

describe("camera position on the place marker (2026-11-16 UI test)", () => {
  const ON_MARKER = {
    label: "Lucky",
    shootLat: 43.072966,
    shootLng: -89.398339,
    shootHeadingDeg: null,
    googlePlace: { ...LUCKY, lat: 43.0729455, lng: -89.398334 },
  };

  it("blocks publishing until the buyer moves or confirms the camera, and never moves it", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, ON_MARKER);
    const ai = fakeAi();
    await generatePlan(deps("alice", { ai }), taskId);
    // No meaningful bearing to a point 2 m away.
    expect(ai.planInputs[0].direction.estimatedTargetBearingDeg).toBeNull();
    expect(ai.planInputs[0].cameraChecks.join()).toMatch(/UNCONFIRMED POSITION/);

    let detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.publishBlockers).toEqual(["position_near_place"]);
    expect([detail.location?.shootLat, detail.location?.shootLng]).toEqual([43.072966, -89.398339]);

    await resolveLocationIssue(deps("alice"), taskId, { action: "confirm_position" });
    detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.publishBlockers).toEqual([]);
    expect(detail.location?.nearPlaceConfirmedAt).not.toBeNull();
  });

  it("accepts the confirmation given while confirming the location", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, { ...ON_MARKER, confirmNearPlace: true });
    expect((await getTaskDetail(deps("alice"), taskId)).publishBlockers).toEqual(["no_plan"]);
  });
});

describe("unspecified orientation", () => {
  it("is kept unspecified and must be chosen before publishing", async () => {
    const ai = fakeAi({
      interpretRequest: async () => {
        const i = interpretFixture();
        i.spec.deliverable.orientation = null;
        return i;
      },
    });
    const { taskId } = await createTaskFromRequest(deps("alice", { ai }), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, SHOOT);
    await generatePlan(deps("alice"), taskId);
    const detail = await getTaskDetail(deps("alice"), taskId);
    expect(detail.spec?.deliverable.orientation).toBeNull();
    expect(detail.publishBlockers).toEqual(["orientation_unspecified"]);
  });
});

describe("spec version history", () => {
  it("plans an old v1 task into a new v2 version and leaves v1 untouched", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    // Replace v1 with the shape stored before 2026-11-16.
    const v1 = store.specs[0];
    const { sequence: _s, direction: _d, ...rest } = v1.spec as Record<string, unknown>;
    v1.spec = { ...rest, schemaVersion: 1, timeOfDay: "midday" };
    const frozen = JSON.stringify(v1.spec);

    await confirmLocation(deps("alice"), taskId, SHOOT);
    const { version, spec } = await generatePlan(deps("alice"), taskId);
    expect(version).toBe(2);
    expect(spec.schemaVersion).toBe(3);
    expect(JSON.stringify(store.specs[0].spec)).toBe(frozen);
  });
});

describe("versions: save, compare, restore (M1a)", () => {
  async function plannedTask() {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    await confirmLocation(deps("alice"), taskId, { ...SHOOT, shootHeadingDeg: 0, googlePlace: LUCKY });
    await generatePlan(deps("alice"), taskId); // v2
    const v2 = (await getVersion(deps("alice"), taskId, 2)).spec;
    return { taskId, v2 };
  }

  it("records revision metadata on the generated plan", async () => {
    const { taskId } = await plannedTask();
    const [v2] = await listVersions(deps("alice"), taskId);
    expect(v2).toMatchObject({ version: 2, source: "ai_plan", revision: { source: "ai_plan", baseVersion: 1 } });
    expect(v2.revision?.summary).toMatch(/Generated 3-shot plan/);
  });

  it("saves manual edits as a new version and leaves earlier versions byte-for-byte unchanged", async () => {
    const { taskId, v2 } = await plannedTask();
    const before = JSON.stringify(store.specs);
    const edited = applyEdit(v2, { kind: "updateShot", shotId: "s3", patch: { instructions: ["Pan left slowly"] } });
    const saved = await saveRevision(deps("alice"), taskId, {
      baseVersion: 2,
      spec: edited,
      revision: revision("user_edit", 2, { summary: "Edited s3" }),
    });
    expect(saved.version).toBe(3);
    expect(JSON.stringify(store.specs.slice(0, 2))).toBe(JSON.stringify(JSON.parse(before)));
    const v3 = await getVersion(deps("alice"), taskId, 3);
    expect(v3).toMatchObject({ current: true, revision: { source: "user_edit", summary: "Edited s3" } });
    expect(v3.spec.shots[2].instructions).toEqual(["Pan left slowly"]);
  });

  it("refuses to save on top of a stale version", async () => {
    const { taskId, v2 } = await plannedTask();
    await saveRevision(deps("alice"), taskId, { baseVersion: 2, spec: v2, revision: revision("user_edit", 2) });
    const err = await saveRevision(deps("alice"), taskId, {
      baseVersion: 2,
      spec: v2,
      revision: revision("user_edit", 2),
    }).catch((e) => e);
    expect(err).toMatchObject({ code: "conflict", details: { reason: "version_conflict" } });
  });

  it("asks for confirmation of constraint changes, then saves them with the acknowledgement recorded", async () => {
    const { taskId, v2 } = await plannedTask();
    const longer = applyEdit(v2, { kind: "setDeliverable", patch: { totalDurationSec: 10 } });
    const err = await saveRevision(deps("alice"), taskId, {
      baseVersion: 2,
      spec: longer,
      revision: revision("user_edit", 2),
    }).catch((e) => e);
    expect(err).toMatchObject({ code: "conflict", details: { reason: "needs_acknowledgement" } });
    const ids = (err.details.issues as { id: string }[]).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(["constraint_changed::totalDurationSec", "duration_mismatch::"]));

    const ok = await saveRevision(deps("alice"), taskId, {
      baseVersion: 2,
      spec: longer,
      revision: revision("user_edit", 2, { acknowledgedWarnings: ids }),
    });
    expect((await getVersion(deps("alice"), taskId, ok.version)).revision?.acknowledgedWarnings).toEqual(ids);
  });

  it("rejects invalid specs and sources a client may not write", async () => {
    const { taskId, v2 } = await plannedTask();
    const broken = applyEdit(v2, { kind: "updateMovement", shotId: "s2", patch: { endFraming: "wide" } });
    expect(
      await codeOf(
        saveRevision(deps("alice"), taskId, { baseVersion: 2, spec: broken, revision: revision("user_edit", 2) }),
      ),
    ).toBe("invalid_input");
    expect(
      await codeOf(
        saveRevision(deps("alice"), taskId, { baseVersion: 2, spec: v2, revision: revision("ai_interpret", 2) }),
      ),
    ).toBe("invalid_input");
    expect(
      await codeOf(
        saveRevision(deps("alice"), taskId, { baseVersion: 2, spec: v2, revision: revision("user_edit", 1) }),
      ),
    ).toBe("invalid_input");
  });

  it("rejects client-forged AI provenance", async () => {
    const { taskId, v2 } = await plannedTask();
    for (const source of ["ai_shot", "ai_plan"] as const) {
      expect(
        await codeOf(
          saveRevision(deps("alice"), taskId, {
            baseVersion: 2,
            spec: v2,
            revision: revision(source, 2),
          }),
        ),
      ).toBe("invalid_input");
    }
    expect(store.specs).toHaveLength(2);
  });

  it("restores an old version as a new version, copying its stored content exactly", async () => {
    const { taskId, v2 } = await plannedTask();
    await saveRevision(deps("alice"), taskId, {
      baseVersion: 2,
      spec: applyEdit(v2, { kind: "deleteShot", shotId: "s3" }),
      revision: revision("user_edit", 2, { acknowledgedWarnings: ["stage_missing::2", "duration_mismatch::"] }),
    });
    const r = await restoreVersion(deps("alice"), taskId, { version: 2, baseVersion: 3 });
    expect(r.version).toBe(4);
    expect(store.specs.find((x) => x.version === 4)?.spec).toEqual(store.specs.find((x) => x.version === 2)?.spec);
    const v4 = await getVersion(deps("alice"), taskId, 4);
    expect(v4.revision).toMatchObject({ source: "restore", restoredFrom: 2, baseVersion: 3 });
    expect(v4.spec.shots).toHaveLength(3);
    expect(await codeOf(restoreVersion(deps("alice"), taskId, { version: 2, baseVersion: 3 }))).toBe("conflict");
  });

  it("keeps another buyer out of every version operation", async () => {
    const { taskId, v2 } = await plannedTask();
    expect(await codeOf(listVersions(deps("bob"), taskId))).toBe("not_found");
    expect(await codeOf(getVersion(deps("bob"), taskId, 2))).toBe("not_found");
    expect(
      await codeOf(saveRevision(deps("bob"), taskId, { baseVersion: 2, spec: v2, revision: revision("user_edit", 2) })),
    ).toBe("not_found");
    expect(await codeOf(restoreVersion(deps("bob"), taskId, { version: 1, baseVersion: 2 }))).toBe("not_found");
  });
});

describe("cross-user isolation at the service level", () => {
  it("hides another user's task everywhere", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    expect(await codeOf(getTaskDetail(deps("bob"), taskId))).toBe("not_found");
    expect(await codeOf(confirmLocation(deps("bob"), taskId, SHOOT))).toBe("not_found");
    expect(await codeOf(generatePlan(deps("bob"), taskId))).toBe("not_found");
    expect(await deps("bob").repo.listTasks(50)).toHaveLength(0);
  });
});

describe("workbench foundation regressions", () => {
  async function planned() {
    const d = deps("alice");
    const { taskId } = await createTaskFromRequest(d, { requestText: LUCKY_REQUEST });
    await confirmLocation(d, taskId, { ...SHOOT, shootHeadingDeg: 0, googlePlace: LUCKY });
    await generatePlan(d, taskId);
    return { d, taskId, v2: (await getVersion(d, taskId, 2)).spec };
  }
  it("editing and restoring cannot validate a plan from an earlier location", async () => {
    const { d, taskId, v2 } = await planned();
    await confirmLocation(d, taskId, { ...SHOOT, label: "New site", shootLat: 40.7, shootLng: -74 });
    const spec = applyEdit(v2, { kind: "updateShot", shotId: "s3", patch: { instructions: ["Pan left slowly"] } });
    await saveRevision(d, taskId, { baseVersion: 2, spec, revision: revision("user_edit", 2) });
    expect((await getTaskDetail(d, taskId)).publishBlockers).toContain("plan_stale");
    await restoreVersion(d, taskId, { version: 2, baseVersion: 3 });
    expect((await getTaskDetail(d, taskId)).task.status).toBe("location_confirmed");
    await generatePlan(d, taskId);
    expect((await getTaskDetail(d, taskId)).publishBlockers).not.toContain("plan_stale");
  });
  it("a changed location while AI runs rejects the result instead of marking it planned", async () => {
    const { d, taskId } = await planned();
    d.ai = fakeAi({
      planShots: async () => {
        await confirmLocation(d, taskId, { ...SHOOT, label: "Another place" });
        return planFixture();
      },
    });
    expect(await codeOf(generatePlan(d, taskId))).toBe("conflict");
    expect(store.specs).toHaveLength(2);
    expect((await getTaskDetail(d, taskId)).task.status).toBe("location_confirmed");
  });
  it("rejects stale generation before an AI call", async () => {
    const { d, taskId } = await planned();
    const ai = fakeAi();
    d.ai = ai;
    expect(await codeOf(generatePlan(d, taskId, 1))).toBe("conflict");
    expect(ai.planInputs).toHaveLength(0);
  });
  it("archived tasks refuse save, restore, generation, location updates and resolution", async () => {
    const { d, taskId, v2 } = await planned();
    store.tasks.find((t) => t.id === taskId)!.status = "archived";
    const calls = [
      () => saveRevision(d, taskId, { baseVersion: 2, spec: v2, revision: revision("user_edit", 2) }),
      () => restoreVersion(d, taskId, { version: 1, baseVersion: 2 }),
      () => generatePlan(d, taskId),
      () => confirmLocation(d, taskId, SHOOT),
      () => resolveLocationIssue(d, taskId, { action: "face_target" }),
    ];
    for (const call of calls) expect(await codeOf(call())).toBe("conflict");
    expect(store.specs).toHaveLength(2);
    expect((await getTaskDetail(d, taskId)).publishBlockers).toContain("archived");
  });
});
