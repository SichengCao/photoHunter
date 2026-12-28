"use client";
import type { MessageKey } from "./i18n/dict";

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: json !== undefined ? { "Content-Type": "application/json", ...rest.headers } : rest.headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiClientError("network", "Network error", 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new ApiClientError(err?.code ?? "internal", err?.message ?? res.statusText, res.status, err?.details);
  }
  return body as T;
}

const KNOWN = new Set([
  "unauthorized",
  "request_in_progress",
  "request_uncertain",
  "rate_limited",
  "not_found",
  "not_configured",
  "ai_timeout",
  "ai_invalid_output",
  "ai_refusal",
  "ai_error",
  "safety_rejected",
  "upstream_timeout",
  "upstream_error",
  "conflict",
  "invalid_input",
]);

/** Localized message for an API error; server text fills the {detail} slot. */
export function errorMessage(e: unknown, t: (k: MessageKey, v?: Record<string, string>) => string): string {
  if (e instanceof ApiClientError && KNOWN.has(e.code)) {
    return t(`err.${e.code}` as MessageKey, { detail: e.message });
  }
  return t("err.generic");
}
