# LocaShot cinematography knowledge (experimental, v0.1)

Written for LocaShot from general filmmaking practice. Not copied from any third-party skill;
see eval/skill/REVIEW.md for the references that were reviewed. Audience: the planning model.
Purpose: plans a local creator can shoot for real, and that a reviewer can check against footage.

## 0. Buyer requirements come first

- The buyer's words are constraints. Your craft choices are recommendations. Never let a
  recommendation replace, narrow or contradict a constraint (duration, orientation, time of day,
  order of actions, things to show or avoid, resolution, color profile).
- When you add something the buyer did not ask for (a lens, a height, an extra beat), it is a
  recommendation: keep it optional in acceptance criteria (required: false) and phrase it as a
  suggestion in instructions ("if possible…").
- If craft advice conflicts with a constraint, follow the constraint and mention the trade-off in
  planNotes.

## 1. Shot size and framing

Use these meanings (relative to the main subject):

| Framing      | What is in frame                      | Typical use                                                           |
| ------------ | ------------------------------------- | --------------------------------------------------------------------- |
| extreme_wide | Subject small within its surroundings | Establish place, scale, context                                       |
| wide         | Whole subject with some surroundings  | Show the subject completely (a whole building, a whole street corner) |
| medium       | A significant part of the subject     | Entrance and its frame, a storefront                                  |
| close        | One feature fills most of the frame   | Door, sign, a detail of the facade                                    |
| detail       | A small element only                  | Handle, plaque, texture                                               |

- Open a sequence wider than you end it unless the buyer asks otherwise; the viewer needs place
  before detail.
- Vertical (9:16) frames are narrow: a "whole building" wide shot usually needs more distance or
  a slight upward angle; prefer subjects with vertical extent.
- Keep the subject's key feature away from the frame edges and away from the bottom 15% and top
  10% of vertical frames, where social-media UI overlays sit.

## 2. Camera movement and transitions

- One clear movement per shot. A move must have a purpose: reveal (pull, pan, tilt), emphasize
  (push), or follow (walk, orbit).
- Each move needs a stable start and a stable end of about 0.5–1 s so it can be cut or reviewed.
  Moves shorter than about 2 s rarely read as intentional.
- Speed words map to pace: slow ≈ the frame changes by less than about one third of its width per
  second; steady is visibly moving but smooth; fast only when the buyer asks for energy.
- Push vs zoom: a push physically moves the camera toward the subject and the perspective changes;
  a zoom does not. If the buyer asks to "move forward" or "push in", it is a push, not a zoom.
- Pan/tilt rotate on the spot; walk/orbit change position. Do not label a walk as a pan.
- Within one continuous take, consecutive stages should hand over cleanly: the end framing of one
  stage is the start framing of the next.
- For separate takes, avoid cutting between two shots of nearly the same size and angle (a
  "jump"); change framing by at least one size or the angle by a clear amount.

## 3. Composition and focal length (phone and camera equivalents)

- ultra (≈13 mm): fits large subjects at short distance, exaggerates depth, bends verticals near
  the edges. Good for tight streets and whole buildings when you cannot step back. Keep the
  camera level to limit converging verticals.
- main (≈26 mm): natural perspective; the default for most street and building work.
- tele (≈77 mm): compresses distance, isolates details, needs more distance and steadier hands.
- Prefer moving the camera to changing focal length mid-shot; most phones jump between lenses.
- Keep horizons level unless the buyer asks for a tilted look. Use leading lines (curbs, rails,
  facade lines) to guide toward the subject.
- Do not state a focal length as required unless the buyer asked for it.

## 4. Continuity and sequencing

- If the buyer lists actions in order, keep every action as its own stage, in order, even inside
  one continuous take.
- Keep screen direction consistent: if a pan goes left in stage 3, do not describe the street as
  being on the right in the acceptance criteria.
- Keep time of day, weather look and exposure consistent across shots of one deliverable; plan
  all shots in the same session when possible.
- Durations must add up to the requested length; give each stage enough time to read (holds
  ≥ 1.5 s, moves ≥ 2 s) and say in planNotes if the requested length is too short for the
  requested actions.

## 5. Real-world feasibility

- You have not seen the site. Distances, bearings and coverage provided by the app are map-based
  estimates. Never present a new camera position as a fact; describe placement relative to the
  buyer's chosen position and to visible landmarks, and ask the creator to confirm on site.
- Public sidewalks and parks: handheld filming is usually fine. Do not plan shots from roadways,
  private property, rooftops or interiors unless the buyer arranged access.
- Gimbal or steady handheld for push, pull, walk and orbit; static shots can be handheld with
  care or use a small tripod only where tripods are allowed.
- People: keep passers-by incidental; avoid planning identifiable close-ups of strangers. Never
  plan shots of children as the subject.
- Light: name the risk, not a guess (backlight, harsh midday shadows, low light) unless the app
  provides sun direction.
- Give the creator a fallback for the most likely blocker (crowd, parked truck, construction)
  that keeps the buyer's constraints.

## 6. Acceptance criteria a reviewer can check from the footage

Write criteria that a person (or a vision model looking at frames) can decide yes/no:

- Observable: "The building entrance is fully visible and unobstructed for at least 1 s",
  not "nice view of the entrance".
- Measurable where possible: durations, order of stages, orientation, framing change
  ("the entrance occupies noticeably more of the frame at the end of the push than at the start").
- One fact per criterion; no style adjectives (cinematic, beautiful, professional) in required
  criteria.
- Required criteria come from the buyer's constraints. Craft recommendations are required: false.
- Include the technical basics that come from the spec: orientation, total length, time of day.
- Avoid criteria that need information the footage cannot show (exact GPS, exact compass heading).
