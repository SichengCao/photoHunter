import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Runs the real migration in an embedded Postgres with a minimal Supabase shim, then checks
// the RLS policies and column privileges as different users.
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const ALICE = "00000000-0000-0000-0000-00000000000a"; // buyer
const BOB = "00000000-0000-0000-0000-00000000000b"; // buyer
const CARA = "00000000-0000-0000-0000-00000000000c"; // creator
const ADAM = "00000000-0000-0000-0000-0000000000ad"; // admin

const SPEC = JSON.stringify({
  difficulty: "T2",
  deliverable: { orientation: "vertical", totalDurationSec: 8 },
  title: "Lucky",
});

let db: PGlite;

async function as(user: string | null) {
  await db.exec("reset role");
  if (user === null) {
    await db.exec("set role anon");
    await db.query("select set_config('request.jwt.claims', '', false)");
  } else {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: user, role: "authenticated" }),
    ]);
  }
}

async function asSuperuser() {
  await db.exec("reset role");
}

async function count(sql: string, params: unknown[] = []) {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) x`, params);
  return r.rows[0].n;
}

async function createTask(user: string) {
  await as(user);
  const r = await db.query<{ id: string }>(
    "select public.create_task_with_spec('Lucky push-in', 'An 8 second vertical clip of the Lucky entrance', 'en', 'allow', null, 1, $1::jsonb) as id",
    [SPEC],
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(read("tests/db/supabase-shim.sql"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) {
    await db.exec(read(`supabase/migrations/${f}`));
  }
  await db.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}'), ('${CARA}'), ('${ADAM}')`);
  await db.exec(`update public.profiles set role = 'creator' where id = '${CARA}'`);
  await db.exec(`update public.profiles set role = 'admin' where id = '${ADAM}'`);
});

describe("profiles", () => {
  it("are created for new auth users", async () => {
    await asSuperuser();
    expect(await count("select * from public.profiles")).toBe(4);
  });

  it("let users edit their name but not their role", async () => {
    await as(BOB);
    await db.query("update public.profiles set display_name = 'Bob' where id = $1", [BOB]);
    await expect(db.query("update public.profiles set role = 'admin' where id = $1", [BOB])).rejects.toThrow(
      /permission denied/,
    );
    expect(await count("select * from public.profiles")).toBe(1); // only their own
  });
});

describe("tasks and specs", () => {
  it("isolate one buyer's data from another", async () => {
    const taskId = await createTask(ALICE);

    await as(ALICE);
    expect(await count("select * from public.tasks where id = $1", [taskId])).toBe(1);
    expect(await count("select * from public.task_spec_versions where task_id = $1", [taskId])).toBe(1);

    await as(BOB);
    expect(await count("select * from public.tasks where id = $1", [taskId])).toBe(0);
    expect(await count("select * from public.task_spec_versions where task_id = $1", [taskId])).toBe(0);

    const upd = await db.query("update public.tasks set title = 'hijacked' where id = $1", [taskId]);
    expect(upd.affectedRows).toBe(0);
    await expect(
      db.query(
        "insert into public.task_spec_versions (task_id, version, source, schema_version, spec) values ($1, 9, 'user_edit', 1, '{}')",
        [taskId],
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.query("select public.add_spec_version($1, 'user_edit', 1, $2::jsonb, 'planned')", [taskId, SPEC]),
    ).rejects.toThrow();

    await as(ALICE);
    const t = await db.query<{ title: string }>("select title from public.tasks where id = $1", [taskId]);
    expect(t.rows[0].title).toBe("Lucky push-in");
  });

  it("number spec versions consecutively and keep them immutable", async () => {
    const taskId = await createTask(ALICE);
    await as(ALICE);
    const v = await db.query<{ v: number }>(
      "select public.add_spec_version($1, 'ai_plan', 1, $2::jsonb, 'planned') as v",
      [taskId, SPEC],
    );
    expect(v.rows[0].v).toBe(2);
    const task = await db.query<{ status: string; current_spec_version: number }>(
      "select status, current_spec_version from public.tasks where id = $1",
      [taskId],
    );
    expect(task.rows[0]).toEqual({ status: "planned", current_spec_version: 2 });

    await expect(
      db.query("update public.task_spec_versions set spec = '{}' where task_id = $1", [taskId]),
    ).rejects.toThrow(/permission denied/);
    await asSuperuser();
    await expect(
      db.query("update public.task_spec_versions set spec = '{}' where task_id = $1", [taskId]),
    ).rejects.toThrow(/immutable/);
  });

  it("do not let buyers clear their own safety verdict", async () => {
    const taskId = await createTask(ALICE);
    await as(ALICE);
    await expect(db.query("update public.tasks set safety_verdict = 'allow' where id = $1", [taskId])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("can only be created by buyers and admins", async () => {
    await as(CARA);
    await expect(
      db.query("select public.create_task_with_spec('t', 'a long enough request', 'en', 'allow', null, 1, $1::jsonb)", [
        SPEC,
      ]),
    ).rejects.toThrow(/row-level security/);
    expect(await createTask(ADAM)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("are visible to admins", async () => {
    await as(ADAM);
    expect(await count("select * from public.tasks")).toBeGreaterThanOrEqual(3);
  });

  it("are invisible to anonymous visitors", async () => {
    await as(null);
    await expect(db.query("select * from public.tasks")).rejects.toThrow(/permission denied/);
    await expect(db.query("select * from public.ai_calls")).rejects.toThrow(/permission denied/);
  });
});

describe("spec revisions (migration 0004)", () => {
  it("write on top of the current version only, with revision metadata", async () => {
    const taskId = await createTask(ALICE);
    await as(ALICE);
    const rev = JSON.stringify({ source: "user_edit", baseVersion: 1 });
    const v = await db.query<{ v: number }>(
      "select public.add_spec_revision($1, 1, 'user_edit', 3, $2::jsonb, $3::jsonb, 'draft') as v",
      [taskId, SPEC, rev],
    );
    expect(v.rows[0].v).toBe(2);
    const row = await db.query<{ revision: { source: string } }>(
      "select revision from public.task_spec_versions where task_id = $1 and version = 2",
      [taskId],
    );
    expect(row.rows[0].revision.source).toBe("user_edit");

    // A stale base (1, while 2 is current) is refused.
    await expect(
      db.query("select public.add_spec_revision($1, 1, 'ai_shot', 3, $2::jsonb, $3::jsonb, 'draft')", [
        taskId,
        SPEC,
        rev,
      ]),
    ).rejects.toThrow(/version conflict/);
    // The new enum values exist.
    await db.query("select public.add_spec_revision($1, 2, 'restore', 3, $2::jsonb, $3::jsonb, 'draft')", [
      taskId,
      SPEC,
      rev,
    ]);
  });

  it("are refused for another buyer's task", async () => {
    const taskId = await createTask(ALICE);
    await as(BOB);
    await expect(
      db.query("select public.add_spec_revision($1, 1, 'user_edit', 3, $2::jsonb, '{}'::jsonb, 'draft')", [
        taskId,
        SPEC,
      ]),
    ).rejects.toThrow(/task not found/);
  });
});

describe("locations", () => {
  it("are isolated and enforce the 30-day Google cache limit", async () => {
    const taskId = await createTask(ALICE);
    await as(ALICE);
    await db.query(
      "insert into public.locations (task_id, label, shoot_lat, shoot_lng, google_place_id, google_cache, google_cached_until) values ($1, 'Lucky', 43.07, -89.39, 'ChIJx', '{}'::jsonb, now() + interval '29 days')",
      [taskId],
    );
    await expect(
      db.query("update public.locations set google_cached_until = now() + interval '31 days' where task_id = $1", [
        taskId,
      ]),
    ).rejects.toThrow(/30 days/);

    await as(BOB);
    expect(await count("select * from public.locations where task_id = $1", [taskId])).toBe(0);
    await expect(
      db.query("insert into public.locations (task_id, label, shoot_lat, shoot_lng) values ($1, 'mine now', 0, 0)", [
        taskId,
      ]),
    ).rejects.toThrow(/row-level security|duplicate key/);
  });

  it("track the heading conflict, defaulting to none and rejecting unknown states", async () => {
    const taskId = await createTask(ALICE);
    await as(ALICE);
    await db.query("insert into public.locations (task_id, label, shoot_lat, shoot_lng) values ($1, 'x', 1, 2)", [
      taskId,
    ]);
    const r = await db.query<{ heading_conflict: string }>(
      "select heading_conflict from public.locations where task_id = $1",
      [taskId],
    );
    expect(r.rows[0].heading_conflict).toBe("none");
    await db.query("update public.locations set heading_conflict = 'unresolved' where task_id = $1", [taskId]);
    await expect(
      db.query("update public.locations set heading_conflict = 'ignored' where task_id = $1", [taskId]),
    ).rejects.toThrow(/check/);
    await as(BOB);
    const upd = await db.query("update public.locations set heading_conflict = 'acknowledged' where task_id = $1", [
      taskId,
    ]);
    expect(upd.affectedRows).toBe(0);
  });

  it("purge expired Google content but keep the place ID and the user's position", async () => {
    const taskId = await createTask(BOB);
    await as(BOB);
    await db.query(
      "insert into public.locations (task_id, label, shoot_lat, shoot_lng, google_place_id, google_cache, google_cached_until) values ($1, 'x', 1, 2, 'ChIJy', '{}'::jsonb, now() + interval '1 day')",
      [taskId],
    );
    await asSuperuser();
    await db.query("alter table public.locations disable trigger locations_google_ttl");
    await db.query("update public.locations set google_cached_until = now() - interval '1 minute' where task_id = $1", [
      taskId,
    ]);
    await db.query("alter table public.locations enable trigger locations_google_ttl");
    const n = await db.query<{ n: number }>("select public.purge_expired_google_cache() as n");
    expect(n.rows[0].n).toBe(1);
    const row = await db.query<{ google_cache: unknown; google_place_id: string; shoot_lat: number }>(
      "select google_cache, google_place_id, shoot_lat from public.locations where task_id = $1",
      [taskId],
    );
    expect(row.rows[0]).toEqual({ google_cache: null, google_place_id: "ChIJy", shoot_lat: 1 });
  });
});

describe("ai_calls", () => {
  it("are logged per user and cannot be attached to someone else's task", async () => {
    const taskId = await createTask(ALICE);
    const insert =
      "insert into public.ai_calls (task_id, operation, model, prompt_version, status, latency_ms) values ($1, 'plan_shots', 'm', 'v', 'ok', 10)";

    await as(ALICE);
    await db.query(insert, [taskId]);
    await db.query(insert, [null]);
    expect(await count("select * from public.ai_calls")).toBe(2);
    await expect(db.query("update public.ai_calls set status = 'error'")).rejects.toThrow(/permission denied/);

    await as(BOB);
    expect(await count("select * from public.ai_calls")).toBe(0);
    await expect(db.query(insert, [taskId])).rejects.toThrow(/row-level security/);
  });
});
