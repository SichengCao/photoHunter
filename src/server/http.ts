import "server-only";
import { unstable_rethrow } from "next/navigation";
import { isAppError } from "@/lib/errors";

export type ApiError = { error: { code: string; message: string; details?: unknown } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

/** Runs a handler and turns AppErrors into JSON responses; anything else is a logged 500. */
export async function respond(fn: () => Promise<unknown>, okStatus = 200): Promise<Response> {
  try {
    const body = await fn();
    return Response.json(body, { status: okStatus });
  } catch (e) {
    // Let Next.js internal control-flow errors (e.g. prerender aborts on request data) through.
    unstable_rethrow(e);
    if (isAppError(e)) {
      const body: ApiError = { error: { code: e.code, message: e.message, details: e.details } };
      const retry = (e.details as { retryAfter?: number } | undefined)?.retryAfter;
      return Response.json(body, {
        status: e.status,
        headers: e.code === "rate_limited" && retry ? { "Retry-After": String(retry) } : undefined,
      });
    }
    console.error("unhandled api error", e);
    const body: ApiError = { error: { code: "internal", message: "Something went wrong." } };
    return Response.json(body, { status: 500 });
  }
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined; // the input schema reports it as invalid_input
  }
}
