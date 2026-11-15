"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/public-env";

let client: SupabaseClient | null = null;

/** Null when Supabase is not configured. */
export function supabaseBrowser(): SupabaseClient | null {
  const { supabaseUrl, supabaseKey } = publicEnv;
  if (!supabaseUrl || !supabaseKey) return null;
  client ??= createBrowserClient(supabaseUrl, supabaseKey);
  return client;
}
