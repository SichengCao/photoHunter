import * as z from "zod";
import { AppError } from "@/lib/errors";

// Every integration is optional at boot so the app runs with whatever credentials exist.
// Code that needs a credential calls require*(), which throws `not_configured`.
const optional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const ServerEnv = z.object({
  NEXT_PUBLIC_SUPABASE_URL: optional.pipe(z.url().optional()),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optional,
  AI_PROVIDER: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.enum(["openai", "anthropic"]).default("openai"),
  ),
  OPENAI_API_KEY: optional,
  ANTHROPIC_API_KEY: optional,
  SUPABASE_SECRET_KEY: optional,
  GOOGLE_MAPS_SERVER_KEY: optional,
  NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: optional,
  NEXT_PUBLIC_GOOGLE_MAP_ID: optional,
  // An empty value (as in .env.example) means "use the default", not 0.
  AI_TIMEOUT_MS: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().min(5_000).max(300_000).default(90_000),
  ),
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (!cached) cached = ServerEnv.parse(process.env);
  return cached;
}

/** For tests. */
export function resetEnvCache() {
  cached = undefined;
}

export type Integration = "supabase" | "ai" | "google_places" | "google_maps_js";

export function integrationStatus(env: ServerEnv = serverEnv()): Record<Integration, boolean> {
  return {
    supabase: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    ai: Boolean(env.AI_PROVIDER === "openai" ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY),
    google_places: Boolean(env.GOOGLE_MAPS_SERVER_KEY),
    google_maps_js: Boolean(env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY),
  };
}

function missing(name: string): never {
  throw new AppError("not_configured", `${name} is not set. See docs/setup.md.`, { missing: name });
}

export function requireSupabase(env: ServerEnv = serverEnv()) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? missing("NEXT_PUBLIC_SUPABASE_URL");
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? missing("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  return { url, key };
}

export function requireAiKey(env: ServerEnv = serverEnv()): string {
  return env.AI_PROVIDER === "openai"
    ? (env.OPENAI_API_KEY ?? missing("OPENAI_API_KEY"))
    : (env.ANTHROPIC_API_KEY ?? missing("ANTHROPIC_API_KEY"));
}

export function requireGoogleServerKey(env: ServerEnv = serverEnv()): string {
  return env.GOOGLE_MAPS_SERVER_KEY ?? missing("GOOGLE_MAPS_SERVER_KEY");
}
