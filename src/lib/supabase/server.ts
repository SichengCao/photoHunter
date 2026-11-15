import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireSupabase } from "@/env";
import { AppError } from "@/lib/errors";

/** A per-request client acting as the signed-in user, so RLS applies to every query. */
export async function supabaseForRequest(): Promise<SupabaseClient> {
  const { url, key } = requireSupabase();
  const store = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        // Route handlers can write cookies; the proxy refreshes sessions for page requests.
        for (const { name, value, options } of toSet) store.set(name, value, options);
      },
    },
  });
}

export async function requireUser(): Promise<{ supabase: SupabaseClient; user: User }> {
  const supabase = await supabaseForRequest();
  // getUser() validates the JWT with Supabase Auth instead of trusting the cookie.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AppError("unauthorized", "Please sign in.");
  return { supabase, user: data.user };
}
