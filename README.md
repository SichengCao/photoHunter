# LocaShot

LocaShot is a marketplace where creators commission real-world footage. The current buyer workbench supports request interpretation, map confirmation, AI shot planning, manual edits, undo/redo, immutable versions, comparison and restore. Marketplace publishing, creator assignment, delivery and payments are not implemented.

- Planning doc (v5): https://claude.ai/artifact/KH9QEJUdGCZQxYKCBtP5c3
- Current status and rollout: [docs/workbench-foundations.md](docs/workbench-foundations.md)
- M0 historical checklist and decisions: [docs/m0-plan.md](docs/m0-plan.md)
- Credentials and setup: [docs/setup.md](docs/setup.md)
- Visual and interaction reference: `prototype/locashot-prototype-v2.html` (open it in a browser)

## Stack

Next.js 16 (App Router, TypeScript) · Supabase (Postgres, Auth, RLS) · OpenAI API (default AI provider; Claude selectable with `AI_PROVIDER=anthropic`) · Google Maps Platform (Places API (New), Maps JavaScript API, Street View metadata) · Zod · Vitest + PGlite.

## Layout

```
src/
  app/                  pages and route handlers (/api/tasks, /api/location/search, /api/health)
  modules/
    ai/                 the single internal AI interface; *-transport.ts are the only SDK touchpoints
    task/               Task Spec schema, inputs, service, repositories
    location/           Google Places search and Street View metadata
    storyboard/         camera geometry and framing math ported from the V2 prototype
  components/           UI; storyboard/ holds the frame diagram and movement preview
  lib/                  env, errors, i18n (typed EN/ZH dictionary), Supabase clients
supabase/migrations/    SQL schema, RLS policies, transactional functions
tests/                  unit tests, RLS tests (PGlite), live AI test
eval/                   sample requests for npm run eval:plan
```

## Commands

| Command                        | What it does                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `npm run dev`                  | Development server on http://localhost:3000                                                   |
| `npm run check`                | Typecheck, lint, unit and RLS tests (offline, no credentials)                                 |
| `npm run test:browser:offline` | Browser regressions with fixture APIs, after a production build; no credentials or paid calls |
| `npm run test:live`            | One real AI run with measured cost and latency                                                |
| `npm run eval:plan`            | The 10-sample eval set through the real pipeline                                              |
| `npm run db:migrate`           | Apply `supabase/migrations` to `DATABASE_URL`                                                 |

## Rules this code keeps

- AI output is validated against Zod schemas. Camera positions, bearings and distances in a plan are marked as AI suggestions that nobody has verified on site.
- Google Maps content is cached for at most 30 days, and only the place ID is kept longer. The shooting position is user data, because the user places it on the map.
- Every AI call is written to `ai_calls` with tokens, estimated cost, latency, status and request ID.
- RLS protects reads. Verified server-only RPCs perform business writes; browser sessions cannot write task versions, locations or AI logs directly.
- Plans record a location revision. Location changes make old plans stale; edits and restores cannot make them current again. Archived tasks reject all mutations.
- Paid endpoints reserve a per-user allowance in Postgres before contacting providers; retries use durable request receipts.
- Secrets live in server environment variables or git-ignored `.env.local`. Writes require `SUPABASE_SECRET_KEY` and migrations through `0006`; never expose this key as `NEXT_PUBLIC_*`.
