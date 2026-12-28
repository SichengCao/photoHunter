import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requireSupabase, serverEnv } from "@/env";
import { AppError } from "@/lib/errors";

/** Never accepts client cookies. Call only after requireUser(), using its verified user id. */
export function serverWriter() {
  const env = serverEnv();
  const key = env.SUPABASE_SECRET_KEY;
  if (!key) throw new AppError("not_configured", "Server database writes are not configured.");
  return createClient(requireSupabase(env).url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
