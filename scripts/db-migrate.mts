// Applies supabase/migrations/*.sql in order, each in its own transaction, and records what
// ran in public.schema_migrations. Usage: npm run db:migrate (reads DATABASE_URL from .env.local).
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Copy the Supabase connection string into .env.local (see docs/setup.md).");
  process.exit(1);
}

const dir = path.resolve(import.meta.dirname, "../supabase/migrations");
const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  await sql`
    create table if not exists public.schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )`;
  // Bookkeeping only: never exposed through the Supabase API.
  await sql`alter table public.schema_migrations enable row level security`;
  await sql`revoke all on public.schema_migrations from anon, authenticated`;

  const applied = new Set(
    (await sql<{ name: string }[]>`select name from public.schema_migrations`).map((r) => r.name),
  );
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const pending = files.filter((f) => !applied.has(f));

  if (pending.length === 0) console.log("Database is up to date.");
  for (const f of pending) {
    const body = fs.readFileSync(path.join(dir, f), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into public.schema_migrations (name) values (${f})`;
    });
    console.log(`Applied ${f}`);
  }
} catch (e) {
  console.error("Migration failed:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await sql.end();
}
