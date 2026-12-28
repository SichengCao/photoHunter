"use client";
import { useRef } from "react";
import { api, ApiClientError } from "./api-client";

/** Keep the receipt key after network/unknown outcomes; a deliberate new input gets a new key. */
export function usePaidRequest() {
  const receipt = useRef<{ input: string; key: string } | null>(null);
  return async function paidApi<T>(path: string, init: RequestInit & { json?: unknown }): Promise<T> {
    const input = JSON.stringify([path, init.method, init.json]);
    if (receipt.current?.input !== input) receipt.current = { input, key: crypto.randomUUID() };
    const current = receipt.current;
    try {
      const result = await api<T>(path, { ...init, headers: { ...init.headers, "Idempotency-Key": current.key } });
      if (receipt.current === current) receipt.current = null;
      return result;
    } catch (e) {
      if (
        e instanceof ApiClientError &&
        !["network", "internal", "request_in_progress", "request_uncertain"].includes(e.code) &&
        receipt.current === current
      )
        receipt.current = null;
      throw e;
    }
  };
}
