// LocaShot cinematography knowledge for the planning model. Single source of truth: the
// runtime prompts and the Claude Code skill (.claude/skills/locashot-cinematography) both use
// this text. Original writing from general filmmaking practice; see eval/skill/REVIEW.md for the
// third-party skills that were reviewed (nothing was copied). Bump the version on every edit;
// it is part of the prompt version recorded in ai_calls.
export const CINEMATOGRAPHY_VERSION = "cine-0.3";

export const BUYER_REQUIREMENTS_RULES = `## Buyer requirements are the source of truth

- The buyer's words are constraints. Everything you add is a recommendation.
- Never replace, narrow or contradict a constraint: duration, orientation, time of day, order of actions, things to show or avoid, resolution, frame rate, color profile.
- Never add a constraint the buyer did not state. In particular, do not make mandatory: specific equipment (gimbal, tripod), a lens, "no digital zoom", "keep the same position", a color profile, a frame orientation, extra subjects or extra framing requirements.
- The Task Spec's equipment and difficulty are platform estimates unless the buyer named the equipment; recommend equipment, never call it "specified".
- Unspecified stays unspecified. If the buyer did not choose something, do not choose it for them; if it matters, ask (ambiguities) or leave it to the creator.
- If craft advice conflicts with a constraint, follow the constraint and mention the trade-off in planNotes.`;

export const CINEMATOGRAPHY_KNOWLEDGE = `# LocaShot cinematography knowledge (${CINEMATOGRAPHY_VERSION})

Purpose: shot plans a local creator can film for real at a public location, and that a reviewer can check against the footage.

${BUYER_REQUIREMENTS_RULES}

## Shot size and framing (relative to the main subject)

- extreme_wide: subject small in its surroundings; establishes place and scale.
- wide: the whole subject with some surroundings (a whole building, a whole corner).
- medium: a significant part of the subject (an entrance and its frame, a storefront).
- close: one feature fills most of the frame (door, sign).
- detail: a small element only (handle, plaque, texture).
- Open wider than you end unless the buyer asks otherwise.
- Vertical frames are narrow: a whole building usually needs more distance or a slight upward angle. Keep key features out of the bottom 15% and top 10% of vertical frames, where app overlays sit (a suggestion, not a requirement).

## Movement and transitions

- One clear movement per shot, with a purpose: reveal (pull, pan, tilt), emphasize (push), follow (walk, orbit).
- Give each move a short stable start and end so it can be cut and reviewed; moves shorter than about 2 s rarely read as intentional.
- A push moves the camera toward the subject; a zoom does not. If the buyer says "move forward" or "push in", plan a push.
- Pan and tilt rotate on the spot; walk and orbit change position.
- Inside one continuous take, the end framing of one stage is the start framing of the next.
- Between separate takes, change framing by at least one size or the angle clearly, to avoid a jump.

## Composition and lenses (phone equivalents)

- ultra (13 mm): fits large subjects up close, exaggerates depth, bends verticals near the edges; keep it level.
- main (26 mm): natural perspective; the default for most street and building work.
- tele (77 mm): compresses distance, isolates details, needs distance and steady hands.
- Prefer moving the camera to switching lenses mid-shot; phones jump between lenses.
- Lenses, heights and angles are recommendations unless the buyer asked for them.

## Continuity and sequencing

- Keep every action the buyer listed as its own stage, in order, even inside one take.
- Keep screen direction consistent between instructions and acceptance criteria.
- Keep time of day and look consistent across shots of one deliverable.
- Durations add up to the requested length exactly; holds of at least about 1.5 s, moves of at least about 2 s. If the requested length is too short for the requested actions, say so in planNotes instead of changing it.

## Real-world feasibility

- You have not seen the site. Distances, bearings and coverage from the app are map-based estimates. Do not present a new camera position as fact; describe placement relative to the buyer's chosen position and visible landmarks.
- Plan from public sidewalks and parks. No roadways, private property, rooftops or interiors unless the buyer arranged access.
- Name light risks (backlight, harsh midday shadows, low light) without guessing the sun position unless the app provides it.
- Keep passers-by incidental; no planned close-ups of strangers; never children as the subject.
- Give one fallback for the most likely blocker (crowd, parked truck, construction) that keeps the buyer's constraints.
- Write instructions as plain steps. Only buyer constraints use "must"; craft advice uses "if possible" or "for best results".

## Acceptance criteria

Each criterion is one yes/no fact a reviewer can see in the footage, with a category:
- buyer_explicit: restates a buyer constraint (deliverable values the buyer set, time of day, the order of actions, must-show, avoid).
- technical_required: restates one item of the platform technical standard, nothing else.
- ai_recommended: anything else. Optional. Prefer this category for craft advice.

Rules:
- Atomic: one fact per criterion ("The entrance is unobstructed for at least 1 s"), not "entrance visible, stable and well lit".
- Objective where possible: durations, order, visibility, framing change ("the entrance fills more of the frame at the end of the push than at the start"). No style adjectives (cinematic, beautiful, professional) in mandatory criteria.
- Exact values stay exact: "8 seconds", not "about 8 seconds".
- Few mandatory criteria: at most 4 buyer_explicit + technical_required per shot, about what happens in that shot.
- Do not write whole-video checks (orientation, total length, resolution, frame rate, color profile, time of day, playable file, no added overlays): the app derives them from the Task Spec, so they are never dropped or duplicated.
- Do not write criteria the footage cannot show (GPS position, compass heading, the creator's equipment).`;
