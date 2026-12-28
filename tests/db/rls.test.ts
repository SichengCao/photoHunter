import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const ALICE = "00000000-0000-0000-0000-00000000000a";
const BOB = "00000000-0000-0000-0000-00000000000b";
const CARA = "00000000-0000-0000-0000-00000000000c";
const ADMIN = "00000000-0000-0000-0000-0000000000ad";
const spec = {
  title: "Lucky",
  difficulty: "T2",
  deliverable: { orientation: "vertical", totalDurationSec: 8 },
  shots: [{ id: "s1" }],
};
const input = {
  title: "Lucky",
  requestText: "An eight second video of Lucky",
  requestLang: "en",
  safetyVerdict: "allow",
  schemaVersion: 3,
  spec,
};
const location = {
  label: "Lucky",
  shootLat: 43.07,
  shootLng: -89.39,
  shootHeadingDeg: null,
  userNotes: null,
  googlePlaceId: "ChIJx",
  googleCache: null,
  googleCachedUntil: null,
  headingConflict: "none",
  nearPlace: false,
  nearPlaceConfirmedAt: null,
};
let db: PGlite;
async function role(who: string) {
  await db.exec("reset role");
  if (who === "service_role" || who === "anon") {
    await db.exec(`set role ${who}`);
    await db.query("select set_config('request.jwt.claims', '{}', false)");
  } else {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: who })]);
  }
}
async function create(actor = ALICE) {
  await role("service_role");
  return (await db.query<{ id: string }>("select public.server_create_task($1,$2) as id", [actor, input])).rows[0].id;
}
async function confirm(taskId: string, actor = ALICE, data = location) {
  await role("service_role");
  return (
    await db.query<{ revision: number }>("select * from public.server_confirm_location($1,$2,$3)", [
      actor,
      taskId,
      data,
    ])
  ).rows[0];
}
async function save(taskId: string, baseVersion: number, overrides: Record<string, unknown> = {}, actor = ALICE) {
  await role("service_role");
  return (
    await db.query<{ v: number }>("select public.server_save_revision($1,$2) as v", [
      actor,
      {
        taskId,
        baseVersion,
        source: "ai_plan",
        schemaVersion: 3,
        spec,
        revision: { source: "ai_plan", baseVersion },
        locationRevision: 1,
        requireCurrentLocation: true,
        ...overrides,
      },
    ])
  ).rows[0].v;
}
async function status(id: string) {
  await role(ALICE);
  return (
    await db.query<{ status: string; current_spec_version: number }>(
      "select status,current_spec_version from public.tasks where id=$1",
      [id],
    )
  ).rows[0];
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
  for (const file of fs.readdirSync(path.join(root, "supabase/migrations")).sort())
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", file), "utf8"));
  for (const id of [ALICE, BOB, CARA, ADMIN]) await db.query("insert into auth.users(id) values($1)", [id]);
  await db.query("update public.profiles set role='creator' where id=$1", [CARA]);
  await db.query("update public.profiles set role='admin' where id=$1", [ADMIN]);
});
afterAll(async () => {
  await db.close();
});

describe("current database access boundary", () => {
  it("keeps self-service profile updates but denies role changes", async () => {
    await role(ALICE);
    await db.query("update public.profiles set display_name='Alice' where id=$1", [ALICE]);
    await expect(db.query("update public.profiles set role='admin' where id=$1", [ALICE])).rejects.toThrow(
      /permission denied/,
    );
  });
  it("restricts creation to buyers/admins and reads to owner/admin", async () => {
    await expect(create(CARA)).rejects.toThrow(/buyer role/);
    await create(ADMIN);
    const id = await create();
    for (const [user, n] of [
      [ALICE, 1],
      [BOB, 0],
      [CARA, 0],
      [ADMIN, 1],
    ] as const) {
      await role(user);
      expect((await db.query("select * from public.tasks where id=$1", [id])).rows).toHaveLength(n);
      expect((await db.query("select * from public.task_spec_versions where task_id=$1", [id])).rows).toHaveLength(n);
    }
    await role("anon");
    await expect(db.query("select * from public.tasks")).rejects.toThrow(/permission denied/);
  });
  it("denies direct owner writes, fabricated provenance/logs and every server RPC", async () => {
    const id = await create();
    await role(ALICE);
    for (const q of [
      "update public.tasks set current_spec_version=99, status='planned' where id=$1",
      "insert into public.task_spec_versions(task_id,version,source,schema_version,spec) values($1,99,'ai_plan',3,'{}')",
      "insert into public.locations(task_id,label,shoot_lat,shoot_lng) values($1,'x',1,2)",
      "insert into public.ai_calls(task_id,operation,model,prompt_version,status,latency_ms) values($1,'plan_shots','m','v','ok',1)",
    ])
      await expect(db.query(q, [id])).rejects.toThrow(/permission denied/);
    const functions = (
      await db.query<{ proname: string; allowed: boolean }>(
        "select proname,has_function_privilege('authenticated',p.oid,'execute') allowed from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (proname like 'server_%' or proname in ('create_task_with_spec','add_spec_version','add_spec_revision'))",
      )
    ).rows;
    expect(functions.length).toBeGreaterThan(7);
    expect(functions.every((f) => !f.allowed)).toBe(true);
    await expect(db.query("select public.server_create_task($1,$2)", [ALICE, input])).rejects.toThrow(
      /permission denied/,
    );
  });
  it("checks the verified actor in service-role writes", async () => {
    const id = await create();
    await expect(confirm(id, BOB)).rejects.toThrow(/task not found/);
    await expect(save(id, 1, {}, BOB)).rejects.toThrow(/task not found/);
  });
});

describe("immutable plans and location provenance", () => {
  it("increments locations atomically, refuses stale generation and keeps edited/restored plans stale", async () => {
    const id = await create();
    expect((await confirm(id)).revision).toBe(1);
    expect(await save(id, 1)).toBe(2);
    expect((await status(id)).status).toBe("planned");
    expect((await confirm(id, ALICE, { ...location, label: "New place" })).revision).toBe(2);
    await expect(save(id, 2)).rejects.toThrow(/location changed/);
    expect((await status(id)).current_spec_version).toBe(2);
    await save(id, 2, { source: "user_edit", requireCurrentLocation: false, locationRevision: 2 });
    expect((await status(id)).status).toBe("location_confirmed");
    await save(id, 3, { source: "restore", requireCurrentLocation: false, revision: { restoredFrom: 2 } });
    expect((await status(id)).status).toBe("location_confirmed");
    await save(id, 4, { locationRevision: 2 });
    expect((await status(id)).status).toBe("planned");
    await role("service_role");
    const rows = (
      await db.query<{ version: number; location_revision: number }>(
        "select version,location_revision from public.task_spec_versions where task_id=$1 order by version",
        [id],
      )
    ).rows;
    expect(rows.map((r) => r.location_revision)).toEqual([null, 1, 1, 1, 2]);
    await expect(db.query("update public.task_spec_versions set spec='{}' where task_id=$1", [id])).rejects.toThrow(
      /immutable/,
    );
  });
  it("refuses stale tabs and byte-changing restores, and clears planned when shots are deleted", async () => {
    const id = await create();
    await confirm(id);
    await save(id, 1);
    await expect(save(id, 1)).rejects.toThrow(/version conflict/);
    await expect(
      save(id, 2, { source: "restore", requireCurrentLocation: false, revision: { restoredFrom: 1 }, spec }),
    ).resolves.toBe(3);
    expect((await status(id)).status).toBe("location_confirmed"); // initial snapshot has no verified provenance
    await expect(
      save(id, 3, {
        source: "restore",
        requireCurrentLocation: false,
        revision: { restoredFrom: 2 },
        spec: { ...spec, title: "forged" },
      }),
    ).rejects.toThrow(/copy/);
    await save(id, 3, { source: "user_edit", requireCurrentLocation: false, spec: { ...spec, shots: [] } });
    expect((await status(id)).status).toBe("location_confirmed");
  });
  it("blocks every mutation after archive, including races at commit time", async () => {
    const id = await create();
    await confirm(id);
    await save(id, 1);
    await role("service_role");
    await db.query("update public.tasks set status='archived' where id=$1", [id]);
    await expect(
      save(id, 2, { source: "restore", requireCurrentLocation: false, revision: { restoredFrom: 1 } }),
    ).rejects.toThrow(/archived/);
    await expect(confirm(id)).rejects.toThrow(/archived/);
    await expect(
      db.query("select public.server_resolve_location($1,$2,1,$3)", [
        ALICE,
        id,
        { nearPlaceConfirmedAt: new Date().toISOString() },
      ]),
    ).rejects.toThrow(/archived/);
  });
  it("refuses location resolution from a stale tab", async () => {
    const id = await create();
    await confirm(id);
    await confirm(id);
    await expect(
      db.query("select public.server_resolve_location($1,$2,1,$3)", [
        ALICE,
        id,
        { nearPlaceConfirmedAt: new Date().toISOString() },
      ]),
    ).rejects.toThrow(/location changed/);
  });
});

describe("cache and logs", () => {
  it("enforces Google TTL and cleans expired content without changing location provenance", async () => {
    const id = await create();
    await expect(
      confirm(id, ALICE, {
        ...location,
        googleCache: {} as never,
        googleCachedUntil: new Date(Date.now() + 31 * 86400000).toISOString() as never,
      }),
    ).rejects.toThrow(/30 days/);
    await confirm(id, ALICE, {
      ...location,
      googleCache: {} as never,
      googleCachedUntil: new Date(Date.now() - 1000).toISOString() as never,
    });
    await db.query("select public.server_maintenance()");
    const l = (
      await db.query("select google_cache,google_place_id,revision from public.locations where task_id=$1", [id])
    ).rows[0];
    expect(l).toEqual({ google_cache: null, google_place_id: "ChIJx", revision: 1 });
    await role(BOB);
    expect((await db.query("select * from public.locations where task_id=$1", [id])).rows).toHaveLength(0);
  });
  it("keeps per-user logs read-only and immutable", async () => {
    const id = await create();
    await role("service_role");
    await db.query(
      "insert into public.ai_calls(user_id,task_id,operation,model,prompt_version,status,latency_ms) values($1,$2,'plan_shots','m','v','ok',1)",
      [ALICE, id],
    );
    await expect(db.query("update public.ai_calls set model='other' where task_id=$1", [id])).rejects.toThrow(
      /immutable/,
    );
    await role(BOB);
    expect((await db.query("select * from public.ai_calls where task_id=$1", [id])).rows).toHaveLength(0);
    await role(ALICE);
    expect((await db.query("select * from public.ai_calls where task_id=$1", [id])).rows).toHaveLength(1);
  });
});

describe("distributed request reservations", () => {
  const claim = async (key: string, resource = key, fingerprint = key, minute = 2, day = 3) => {
    await role("service_role");
    return (
      await db.query<{ r: { kind: string; token: string; result?: unknown } }>(
        "select public.server_claim_paid_request($1,'generate_plan',$2,$3,$4,$5,$6) r",
        [BOB, key, fingerprint, resource, minute, day],
      )
    ).rows[0].r;
  };
  it("deduplicates keys, serializes same-task generation and replays completed receipts", async () => {
    const first = await claim("first", "task");
    expect(first.kind).toBe("start");
    expect((await claim("first", "task")).kind).toBe("busy");
    expect((await claim("second", "task")).kind).toBe("busy");
    expect((await claim("first", "task", "different")).kind).toBe("mismatch");
    await db.query("select public.server_finish_paid_request($1,'generate_plan','first',$2,$3)", [
      BOB,
      first.token,
      { ok: true, body: { version: 2 } },
    ]);
    expect((await claim("first", "task")).result).toEqual({ ok: true, body: { version: 2 } });
    expect((await claim("second")).kind).toBe("start");
    expect((await claim("third")).kind).toBe("limited");
  });
  it("counts failures against the day allowance and never restarts an expired reservation", async () => {
    await role("service_role");
    await db.query(
      "update public.paid_requests set created_at=now()-interval '2 minutes',lease_until=now()-interval '1 second' where actor=$1",
      [BOB],
    );
    expect((await claim("second")).kind).toBe("unknown");
    expect((await claim("third")).kind).toBe("start");
    expect((await claim("fourth", "fourth", "fourth", 10, 3)).kind).toBe("limited");
    await role(BOB);
    await expect(db.query("select * from public.paid_requests")).rejects.toThrow(/permission denied/);
  });
});
