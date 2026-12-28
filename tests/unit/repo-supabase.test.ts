import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { supabaseTaskRepo } from "@/modules/task/repo-supabase";

// Exercise the real PostgREST client: composite RPC results need a singular Accept
// header, otherwise PostgREST returns an array and row validation fails.
describe("server writer transport", () => {
  it("requests singular location rows and sends the verified actor and revision", async () => {
    const calls: { path: string; accept: string | null; body: Record<string, unknown> }[] = [];
    const row = {
      id: "location",
      task_id: "task",
      revision: 2,
      label: "Lucky",
      shoot_lat: 43,
      shoot_lng: -89,
      shoot_heading_deg: 90,
      user_notes: null,
      google_place_id: null,
      google_cache: null,
      google_cached_until: null,
      heading_conflict: "none",
      heading_conflict_resolved_at: null,
      near_place: false,
      near_place_confirmed_at: null,
      confirmed_at: "2026-12-29T00:00:00Z",
    };
    const db = createClient("https://test.invalid", "test-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers);
          const accept = headers.get("accept");
          calls.push({ path: String(input), accept, body: JSON.parse(String(init?.body)) });
          return Response.json(accept === "application/vnd.pgrst.object+json" ? row : [row]);
        },
      },
    });
    const repo = supabaseTaskRepo(db, () => db, "verified-user");
    const location = {
      label: "Lucky",
      shootLat: 43,
      shootLng: -89,
      shootHeadingDeg: 90,
      userNotes: null,
      googlePlaceId: null,
      googleCache: null,
      googleCachedUntil: null,
      headingConflict: "none" as const,
      nearPlace: false,
      nearPlaceConfirmedAt: null,
    };
    expect((await repo.upsertLocation("task", location)).revision).toBe(2);
    expect(
      (
        await repo.updateHeading("task", 2, {
          shootHeadingDeg: 90,
          headingConflict: "none",
          headingConflictResolvedAt: null,
        })
      ).shootHeadingDeg,
    ).toBe(90);
    expect((await repo.confirmNearPlace("task", 2, row.confirmed_at)).taskId).toBe("task");
    expect(calls.every((c) => c.accept === "application/vnd.pgrst.object+json")).toBe(true);
    expect(calls.every((c) => c.body.p_actor === "verified-user" && c.body.p_task === "task")).toBe(true);
    expect(calls[0].path).toContain("/rpc/server_confirm_location");
    expect(
      calls.slice(1).every((c) => c.body.p_revision === 2 && c.path.includes("/rpc/server_resolve_location")),
    ).toBe(true);
  });
});
