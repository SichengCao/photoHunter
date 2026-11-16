import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import type { AiCallRecord } from "@/modules/ai/logger";
import type { AiService, PlanContext } from "@/modules/ai/service";
import type { LocationRow, SpecVersionRow, TaskRepo, TaskRow } from "@/modules/task/repo";
import {
  confirmLocation,
  createTaskFromRequest,
  generatePlan,
  getTaskDetail,
  GOOGLE_CACHE_TTL_MS,
  type TaskDeps,
} from "@/modules/task/service";
import { TaskSpec } from "@/modules/task/spec";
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
        createdAt: now,
      });
      return id;
    },
    async addSpecVersion(taskId, source, schemaVersion, spec, status) {
      const t = mine(taskId);
      if (!t) throw new AppError("not_found", "Task not found.");
      const version = Math.max(...store.specs.filter((s) => s.taskId === taskId).map((s) => s.version)) + 1;
      store.specs.push({
        id: crypto.randomUUID(),
        taskId,
        version,
        source,
        schemaVersion,
        spec: structuredClone(spec),
        createdAt: "",
      });
      t.currentSpecVersion = version;
      t.status = status;
      return version;
    },
    getTask: async (id) => mine(id),
    listTasks: async () => store.tasks.filter((t) => t.buyerId === userId),
    async setStatus(id, status) {
      const t = mine(id);
      if (t) t.status = status;
    },
    getSpecVersion: async (taskId, v) =>
      mine(taskId) ? (store.specs.find((s) => s.taskId === taskId && s.version === v) ?? null) : null,
    async upsertLocation(taskId, l) {
      if (!mine(taskId)) throw new AppError("not_found", "Task not found.");
      store.locations = store.locations.filter((x) => x.taskId !== taskId);
      const row = { id: crypto.randomUUID(), taskId, ownerId: userId, confirmedAt: new Date().toISOString(), ...l };
      store.locations.push(row);
      return row;
    },
    getLocation: async (taskId) => store.locations.find((l) => l.taskId === taskId && l.ownerId === userId) ?? null,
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

describe("cross-user isolation at the service level", () => {
  it("hides another user's task everywhere", async () => {
    const { taskId } = await createTaskFromRequest(deps("alice"), { requestText: LUCKY_REQUEST });
    expect(await codeOf(getTaskDetail(deps("bob"), taskId))).toBe("not_found");
    expect(await codeOf(confirmLocation(deps("bob"), taskId, SHOOT))).toBe("not_found");
    expect(await codeOf(generatePlan(deps("bob"), taskId))).toBe("not_found");
    expect(await deps("bob").repo.listTasks(50)).toHaveLength(0);
  });
});
