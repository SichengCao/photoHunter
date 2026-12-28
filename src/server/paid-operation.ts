import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError, isAppError, type ErrorCode } from "@/lib/errors";
import { serverWriter } from "@/lib/supabase/writer";

// Request allowances, not a dollar budget. AI retry/token limits are enforced separately.
export const PAID_LIMITS = {
  create_task: [3, 20],
  generate_plan: [3, 30],
  location_search: [20, 200],
  confirm_location: [10, 100],
} as const;
type Operation = keyof typeof PAID_LIMITS;
type Result = { ok: true; body: unknown } | { ok: false; code: ErrorCode; message: string; details?: unknown };

/** Stable canonical JSON: property order must not change the meaning of a retry. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function paidOperation(actor: string, writer: () => SupabaseClient = serverWriter) {
  return async function run<T>(
    req: Request,
    operation: Operation,
    resource: string,
    payload: unknown,
    work: () => Promise<T>,
  ): Promise<T> {
    const fingerprint = createHash("sha256").update(canonical({ resource, payload })).digest("hex");
    // Legacy callers without a key deduplicate identical requests in a ten-minute window.
    const key = req.headers.get("Idempotency-Key") ?? `${fingerprint}:${Math.floor(Date.now() / 600_000)}`;
    if (!/^[\w:-]{1,128}$/.test(key)) throw new AppError("invalid_input", "Invalid Idempotency-Key.");
    const db = writer();
    const [minute, day] = PAID_LIMITS[operation];
    const { data, error } = await db.rpc("server_claim_paid_request", {
      p_actor: actor,
      p_operation: operation,
      p_key: key,
      p_fingerprint: fingerprint,
      p_resource: resource,
      p_minute_limit: minute,
      p_day_limit: day,
    });
    if (error) throw new AppError("not_configured", "Request protection is unavailable. Please try later.");
    if (data?.kind === "limited")
      throw new AppError("rate_limited", "Request allowance reached.", { retryAfter: data.retryAfter });
    if (data?.kind === "busy") throw new AppError("request_in_progress", "A request is already running. Please wait.");
    if (data?.kind === "mismatch")
      throw new AppError("conflict", "This request key was already used for different input.");
    if (data?.kind === "unknown")
      throw new AppError("request_uncertain", "The previous request may have completed. Reload before trying again.");
    const unwrap = (r: Result): T => {
      if (!r.ok) throw new AppError(r.code, r.message, r.details);
      return r.body as T;
    };
    if (data?.kind === "replay") return unwrap(data.result as Result);
    if (data?.kind !== "start" || !data.token)
      throw new AppError("not_configured", "Request protection is unavailable.");
    let result: Result;
    try {
      result = { ok: true, body: await work() };
    } catch (e) {
      if (!isAppError(e)) console.error("paid operation failed", e);
      result = isAppError(e)
        ? { ok: false, code: e.code, message: e.message, details: e.details }
        : { ok: false, code: "upstream_error", message: "The operation failed. Reload before retrying." };
    }
    const done = await db.rpc("server_finish_paid_request", {
      p_actor: actor,
      p_operation: operation,
      p_key: key,
      p_token: data.token,
      p_result: result,
    });
    // Do not repeat the work if receipt storage fails. The reservation remains pending.
    if (done.error)
      throw new AppError("request_uncertain", "The result could not be confirmed. Reload before retrying.");
    return unwrap(result);
  };
}
