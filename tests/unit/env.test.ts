import { afterEach, describe, expect, it, vi } from "vitest";
import { integrationStatus, resetEnvCache, serverEnv } from "@/env";

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("server env", () => {
  it("treats blank values from .env.example as unset", () => {
    vi.stubEnv("AI_TIMEOUT_MS", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const env = serverEnv();
    expect(env.AI_TIMEOUT_MS).toBe(90_000);
    expect(integrationStatus(env).anthropic).toBe(false);
    expect(integrationStatus(env).supabase).toBe(false);
  });

  it("reads a configured timeout and rejects nonsense", () => {
    vi.stubEnv("AI_TIMEOUT_MS", "30000");
    expect(serverEnv().AI_TIMEOUT_MS).toBe(30_000);
    resetEnvCache();
    vi.stubEnv("AI_TIMEOUT_MS", "10");
    expect(() => serverEnv()).toThrow();
  });
});
