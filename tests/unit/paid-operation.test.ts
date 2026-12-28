import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";
import { canonical, paidOperation } from "@/server/paid-operation";

function harness(claim: unknown, finishError: unknown = null) {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce({ data: claim, error: null })
    .mockResolvedValueOnce({ data: null, error: finishError });
  const run = paidOperation("verified-user", () => ({ rpc }) as unknown as SupabaseClient);
  const req = new Request("http://localhost/api/tasks", { headers: { "Idempotency-Key": "test-key" } });
  return { rpc, run, req };
}
describe("paid operation boundary", () => {
  it("canonicalizes JSON object key order without changing arrays", () => {
    expect(canonical({ b: [2, 1], a: { d: 2, c: 1 } })).toBe(canonical({ a: { c: 1, d: 2 }, b: [2, 1] }));
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
  });
  it("reserves with the authenticated actor, persists a receipt, and invokes work once", async () => {
    const { rpc, run, req } = harness({ kind: "start", token: "lease" });
    const work = vi.fn().mockResolvedValue({ taskId: "one" });
    expect(await run(req, "create_task", "new", { text: "hello" }, work)).toEqual({ taskId: "one" });
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_actor: "verified-user",
      p_minute_limit: 3,
      p_day_limit: 20,
      p_key: "test-key",
    });
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_token: "lease", p_result: { ok: true, body: { taskId: "one" } } });
    expect(work).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["limited", "rate_limited"],
    ["busy", "request_in_progress"],
    ["mismatch", "conflict"],
    ["unknown", "request_uncertain"],
  ])("never calls a paid provider for %s", async (kind, code) => {
    const { run, req } = harness({ kind, retryAfter: 60 });
    const work = vi.fn();
    await expect(run(req, "generate_plan", "task", {}, work)).rejects.toMatchObject({ code });
    expect(work).not.toHaveBeenCalled();
  });
  it("replays both successful and failed receipts without invoking work", async () => {
    for (const result of [
      { ok: true, body: { version: 2 } },
      { ok: false, code: "ai_timeout", message: "timeout" },
    ]) {
      const { run, req } = harness({ kind: "replay", result });
      const work = vi.fn();
      const p = run(req, "generate_plan", "task", {}, work);
      if (result.ok) expect(await p).toEqual({ version: 2 });
      else await expect(p).rejects.toMatchObject({ code: "ai_timeout" });
      expect(work).not.toHaveBeenCalled();
    }
  });
  it("records provider failures and does not refund the reservation", async () => {
    const { run, req, rpc } = harness({ kind: "start", token: "lease" });
    await expect(
      run(req, "generate_plan", "task", {}, async () => {
        throw new AppError("ai_timeout", "Timeout");
      }),
    ).rejects.toMatchObject({ code: "ai_timeout" });
    expect(rpc.mock.calls[1][1].p_result).toMatchObject({ ok: false, code: "ai_timeout" });
  });
  it("fails closed if the ledger is unavailable or completion is uncertain", async () => {
    const { run, req } = harness({ kind: "start", token: "lease" }, { message: "offline" });
    const work = vi.fn().mockResolvedValue({ version: 2 });
    await expect(run(req, "generate_plan", "task", {}, work)).rejects.toMatchObject({ code: "request_uncertain" });
    expect(work).toHaveBeenCalledTimes(1);
    const down = vi.fn().mockResolvedValue({ error: { message: "offline" }, data: null });
    const r = paidOperation("u", () => ({ rpc: down }) as unknown as SupabaseClient);
    work.mockClear();
    await expect(r(req, "generate_plan", "task", {}, work)).rejects.toMatchObject({ code: "not_configured" });
    expect(work).not.toHaveBeenCalled();
  });
});
