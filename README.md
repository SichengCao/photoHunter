# LocaShot

LocaShot is a marketplace where creators commission real-world footage. This repository holds MVP 1, milestone M0: a buyer types a shooting request, confirms the location and the camera position on a map, and gets a structured AI-generated shot plan, stored in the database.

- Planning doc (v5): https://claude.ai/artifact/KH9QEJUdGCZQxYKCBtP5c3
- M0 checklist and decisions: [docs/m0-plan.md](docs/m0-plan.md)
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
tests/                  unit tests, RLS tests (PGlite), live Claude test
eval/                   sample requests for npm run eval:plan
```

## Commands

| Command              | What it does                                                  |
| -------------------- | ------------------------------------------------------------- |
| `npm run dev`        | Development server on http://localhost:3000                   |
| `npm run check`      | Typecheck, lint, unit and RLS tests (offline, no credentials) |
| `npm run test:live`  | One real Claude run with measured cost and latency            |
| `npm run eval:plan`  | The 10-sample eval set through the real pipeline              |
| `npm run db:migrate` | Apply `supabase/migrations` to `DATABASE_URL`                 |

## Rules this code keeps

- Claude output is validated against Zod schemas. Camera positions, bearings and distances in a plan are marked as AI suggestions that nobody has verified on site.
- Google Maps content is cached for at most 30 days, and only the place ID is kept longer. The shooting position is user data, because the user places it on the map.
- Every Claude call is written to `ai_calls` with tokens, estimated cost, latency, status and request ID.
- Row level security is on for every table and tested for cross-user isolation.
- Secrets live only in `.env.local`, which is git-ignored.
