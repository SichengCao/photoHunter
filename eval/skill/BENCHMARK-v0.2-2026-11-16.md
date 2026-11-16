<!-- copied from eval/results/bench-skill-2026-11-16T10-40-24-282Z.md and eval/results/bench-skill-2026-11-16T10-46-23-086Z.md; raw JSON is in eval/results (git-ignored) -->

# Skill benchmark 2026-11-16T10:40:24.271Z · openai · cine-0.2 · 10 samples × 2 reps

| Metric                                              | Baseline | Skill  |
| --------------------------------------------------- | -------- | ------ |
| Runs with errors                                    | 2        | 3      |
| Non-ok AI calls (retries, cut-offs)                 | 2        | 3      |
| Requirement checks passed (%)                       | 100.0    | 100.0  |
| Stage-rule problems (total)                         | 0        | 0      |
| Duration off target (avg %)                         | 0.0      | 0.0    |
| Clean stage handovers in one take (rate)            | 1.00     | 1.00   |
| Too-short shots (total)                             | 0        | 0      |
| Shots per plan                                      | 2.0      | 1.9    |
| Mandatory criteria per plan                         | 7.4      | 6.7    |
| Optional (ai_recommended) criteria per plan         | 0.3      | 0.8    |
| Mandatory criteria bundling several facts (total)   | 0        | 0      |
| Mandatory criteria weakening an exact value (total) | 0        | 0      |
| Mandatory criteria with style adjectives (total)    | 0        | 0      |
| Mandatory criteria with a measurable cue (%)        | 47       | 56     |
| Plan notes per plan                                 | 3.5      | 4.3    |
| Judge: requirements (1–5)                           | 3.47     | 4.27   |
| Judge: sequencing (1–5)                             | 4.93     | 4.93   |
| Judge: feasibility (1–5)                            | 4.00     | 4.40   |
| Judge: acceptance (1–5)                             | 3.93     | 4.00   |
| Interpret input tokens                              | 1213     | 1401   |
| Plan input tokens (incl. cached)                    | 1979     | 3161   |
| Plan cached input tokens                            | 1333     | 2363   |
| Plan output tokens                                  | 1152     | 1176   |
| Plan latency, mean (s)                              | 23.9     | 25.6   |
| Plan latency, median (s)                            | 23.6     | 25.9   |
| Plan reasoning tokens                               | 262      | 262    |
| Cut-off calls (max_tokens)                          | 0        | 0      |
| Retried attempts                                    | 0        | 0      |
| Cost per task, interpret + plan ($)                 | 0.0143   | 0.0149 |

Judge preference (blind, order randomized): skill 11 · baseline 3 · tie 1
Judge cost (eval only): $0.1372

Judge reasons:

- lucky-en r1 (skill = A, preferred A): Both provide coherent eight-second sequences, defer the unresolved shooting direction, and require on-site framing and route checks rather than assuming access. A preserves the requested coverage and has stronger acceptance checks, including full-video stability, playback and clean delivery. Its main addition is requiring a supposedly specified gimbal that the buyer never specified. B additionally
- lucky-zh r1 (skill = A, preferred A): 两案均覆盖8秒、竖屏、白天、整楼全景→缓慢前推入口→左摇街道及稳定要求，验收项也基本是单一、可观察的检查。两案都额外要求稳定器，A还误称其为任务指定；B进一步强制使用超广角。两案安排的4秒慢推从整楼全景变成入口中景，在地图估算距离下均缺乏可执行保证。A明确指出这一风险，并将镜头和景别作为建议、要求必要时先确认，因此比B更审慎可行。
- hollywood-broll r1 (skill = A, preferred A): Both preserve the buyer’s constraints and provide a coherent three-shot, 15-second sequence. A more carefully conditions framing on verified access and visibility. B’s rightward pan assumes enough visible neon frontage, although its site-check note mitigates this. A also makes steadiness more directly checkable through the absence of abrupt shakes; B uses the less operational criterion 'remains ​⁠
- venice-golden r1 (skill = B, preferred B): B preserves the requested capture and action order with fewer mandatory additions and makes its timing guidance optional. A unnecessarily mandates a tripod, approximate focal length, fixed hold durations, and locked camera settings. Both sensibly verify the rightward reveal on site rather than assuming visibility. Both acceptance lists omit duration, location, and platform technical checks; A also
- griffith-static r1 (skill = B, preferred B): B preserves the requested two static, horizontal, five-second morning shots without requiring an unstated dome composition. A additionally mandates keeping the dome’s full outline visible. Both provide clear sequencing and practical on-site verification. Both acceptance lists omit front-lawn verification and platform playback/clean-file checks; B also omits a morning-light check.
- vague-coffee r1 (skill = B, preferred A): Both provide a coherent, executable 10-second shot and explicitly verify the unknown shop and sightline rather than assuming visibility. A adds an unstated restriction on prominently showing customers; B unnecessarily narrows the footage to an exterior storefront. Both acceptance lists correctly cover duration, playback and clean delivery, but omit verification that the shop is in LA. A is mildly
- union-station-walk r1 (skill = B, preferred tie): Both preserve the requested location, approach, duration, vertical orientation, midday timing and smooth gimbal movement. Both unnecessarily prescribe slow travel and wide-to-medium framing; A additionally prohibits zooming. Each provides a coherent, executable single-shot plan and explicitly checks uncertain access and routing. Both acceptance lists omit midday, gimbal use, playback integrity and
- santa-monica-pier-zh r1 (skill = B, preferred A): Both preserve the requested setting, sunset timing, landscape orientation, stability, action order and 20-second duration. Both unnecessarily require a gimbal and physical backward movement instead of allowing zoom, making execution dependent on a safe retreat path. A additionally mandates continuous recording and fixed camera height; B falsely calls the gimbal task-specified. Both provide clear,
- drone-redline r1 (skill = B, preferred B): B preserves the requested shot while explicitly making orbit direction and framing recommendations. A adds mandatory whole-sign visibility, clockwise movement, consistent framing and no zoom. Both provide a coherent single-shot sequence and appropriately require verification of drone permissions, though an authorized route remains unconfirmed. Both acceptance lists are observable but omit playback
- lucky-en r2 (skill = B, preferred B): B makes more nonrequested composition and movement suggestions optional. A additionally mandates an unchanged ultra-wide lens, no zoom, an opening entrance view, and planted feet. Both preserve the requested action order, total eight-second allocation, and unresolved shooting direction, while appropriately requiring on-site access checks. Both still impose unrequested equipment and entrance-extent
- lucky-zh r2 (skill = A, preferred A): 两案均覆盖8秒竖屏、白天、整楼全景→缓慢前推入口→左摇街道的顺序，阶段清楚且时长合计正确。A将镜头选择和中景目标明确列为建议，现场适应性更好；B强制超广角、固定倍率，并要求4秒慢推由整楼全景收紧至入口中景，在地图估算约51米的起点下可行性较弱，虽有风险提示，仍未消除执行要求的矛盾。两案均额外要求使用稳定器，超出买家仅要求画面稳定的约束。所列验收项基本均为可观察的单项检查，A的额外建议也正确标为可选。
- griffith-static r2 (skill = A, preferred A): A preserves the requested coverage while making lens choice and lawn visibility optional, allowing execution with an ordinary phone. B adds mandatory lawn visibility, tele-lens use and an unclipped dome top; its tele requirement has no fallback. Both clearly separate the two static five-second shots. B has stronger acceptance coverage, explicitly checking the front-lawn location and platform clean
- union-station-walk r2 (skill = A, preferred A): A preserves the requested walkthrough while making uncertain framing outcomes optional and requiring on-site access checks. B adds an unrequested no-zoom restriction and mandates keeping the windows visible and growing larger despite unverified sightlines. Both provide a coherent 12-second move. A's no-abrupt-jolts check is more observable than B's subjective 'appears smooth'; neither includes an–
- santa-monica-pier-zh r2 (skill = B, preferred A): 两案均覆盖20秒横屏、日落、稳定、先摩天轮远景再拉远展示海滩和人群，阶段清楚且时长合理。但都把“拉远”限为实际后退、禁止变焦，并强制使用云台，增加了买家未要求的限制。两案均要求现场核实可见性和安全后退空间，没有把未知场地条件当作事实，但执行仍依赖核实结果。A的验收项更忠实于买家要求，并明确时长容差；B把“后退”也列为买家明确要求，验收范围被不必要地收窄。
- drone-redline r2 (skill = A, preferred A): A preserves the requested aerial circling shot while treating orbit direction and full-sign framing as recommendations. B unnecessarily mandates clockwise movement, full-sign framing, continuous visibility and a partial orbit. Both clearly organize a single 10-second shot, but execution requires a drone and unverified flight and launch permissions; neither is executable with ordinary phone/gimbal.

## Rerun of pairs lost to laptop sleep (caffeinate, 1 rep)

| Metric                                                                   | Baseline | Skill  |
| ------------------------------------------------------------------------ | -------- | ------ |
| Runs with errors                                                         | 1        | 0      |
| Non-ok AI calls (retries, cut-offs)                                      | 1        | 0      |
| Requirement checks passed (%)                                            | 100.0    | 100.0  |
| Stage-rule problems (total)                                              | 0        | 0      |
| Duration off target (avg %)                                              | 0.0      | 0.0    |
| Clean stage handovers in one take (rate)                                 | —        | —      |
| Too-short shots (total)                                                  | 0        | 0      |
| Shots per plan                                                           | 1.7      | 1.7    |
| Mandatory criteria per plan                                              | 5.0      | 5.0    |
| Optional (ai_recommended) criteria per plan                              | 1.3      | 1.0    |
| Mandatory criteria bundling several facts (total)                        | 0        | 0      |
| Mandatory criteria weakening an exact value (total)                      | 0        | 0      |
| Mandatory criteria with style adjectives (total)                         | 0        | 0      |
| Mandatory criteria with a measurable cue (%)                             | 68       | 57     |
| Plan notes per plan                                                      | 2.3      | 4.0    |
| Judge: requirements (1–5)                                                | 4.00     | 4.00   |
| Judge: sequencing (1–5)                                                  | 4.67     | 5.00   |
| Judge: feasibility (1–5)                                                 | 4.33     | 4.67   |
| Judge: acceptance (1–5)                                                  | 3.67     | 3.67   |
| Interpret input tokens                                                   | 1205     | 1390   |
| Plan input tokens (incl. cached)                                         | 1912     | 3088   |
| Plan cached input tokens                                                 | 1523     | 2701   |
| Plan output tokens                                                       | 946      | 1088   |
| Plan latency, mean (s)                                                   | 19.2     | 25.4   |
| Plan latency, median (s)                                                 | 20.8     | 24.4   |
| Plan reasoning tokens                                                    | 224      | 286    |
| Cut-off calls (max_tokens)                                               | 0        | 0      |
| Retried attempts                                                         | 0        | 0      |
| Cost per task, interpret + plan ($)                                      | 0.0108   | 0.0128 |
| Judge preference (blind, order randomized): skill 2 · baseline 1 · tie 0 |

## Notes

- Same requests and the same location context for both variants and for the judge.
- Five failures in round 2 lined up with macOS "Clamshell Sleep" periods of 917–938 s in
  `pmset -g log`: the process was suspended, so no deadline could fire. The affected pairs were
  rerun with `caffeinate -i`. One `privacy-redline` interpretation still hit the 60 s deadline
  (once per variant across all runs); the screen now returns its rejection without waiting.
- Combined blind preference: knowledge v0.2 13 · baseline 4 · tie 1.

## Manual review (5 representative pairs)

| Sample                      | Finding                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| lucky-en (heading conflict) | v0.2 states whole-video values once, not per shot; pan widens to reveal the street. Called an inferred gimbal "the specified gimbal"; 5 plan notes.                                              |
| venice-golden               | Both fold "start on the palms" into the pan (interpret fix works). v0.2 keeps the lens as a suggestion but dropped "4K 10-bit Log" from acceptance: the one-shot plan hit the 4-mandatory limit. |
| vague-coffee                | Equivalent; v0.2 asks about the unspecified orientation.                                                                                                                                         |
| drone-redline               | v0.2 categorises "4K" correctly as buyer_explicit (baseline: technical_required).                                                                                                                |
| union-station-walk          | Both dropped "midday" from acceptance (same per-shot limit).                                                                                                                                     |

Changes made after the review, before integration (cine-0.3): whole-video checks are derived
from the Task Spec by code (`deliverable-checks.ts`), so the AI writes only shot-specific
criteria; equipment is presented as a recommendation; at most 4 plan notes. Confirmation run
(production prompts, 10 cases): 81/81 checks, 0 errors, 0 retries, no whole-video criteria inside
shots, 41 mandatory shot criteria across 9 plans (4.6 per plan), $0.142 in total.
