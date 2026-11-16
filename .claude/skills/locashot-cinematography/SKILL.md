---
name: locashot-cinematography
description: LocaShot's cinematography and acceptance-criteria rules for commissioned real-world footage. Use when reviewing or changing shot plans, the planning or interpretation prompts, acceptance-criteria logic, or the plan eval/benchmark.
---

# LocaShot cinematography

The rules live in one place: `src/modules/ai/knowledge/cinematography.ts`. Read that file; do not
copy its text here or anywhere else. The app's runtime prompts (OpenAI planner) load the same
module, so this skill and production stay in sync.

## When reviewing a shot plan

Check it against the module's sections, in this order:

1. Buyer requirements: nothing narrowed, contradicted or added; unspecified fields left unspecified.
2. Acceptance criteria: atomic, observable; categories correct (`buyer_explicit` only for the
   buyer's words, `technical_required` only for items in `src/modules/task/standards.ts`,
   everything else `ai_recommended`); at most 4 mandatory per shot; no whole-video checks in
   shots (those come from `src/modules/task/deliverable-checks.ts`).
3. Sequencing: requested stages kept, in order, with matching movements (`stageProblems`).
4. Feasibility: no camera position stated as fact; map estimates labelled as estimates.

## When changing the rules or prompts

1. Edit `cinematography.ts` (or `src/modules/ai/prompts.ts`) and bump `CINEMATOGRAPHY_VERSION`
   or the prompt version; versions are recorded in `ai_calls`.
2. Run `npm test`, then `npm run eval:plan` (10 cases), then `npm run bench:skill` for an A/B
   comparison when the change affects plan quality. Keep the laptop awake (`caffeinate -i`):
   sleep suspends the run and shows up as 15-minute "timeouts".
3. Record the result in `eval/skill/` before integrating.

Do not vendor third-party skills or add scripts to this skill; see `eval/skill/REVIEW.md`.
