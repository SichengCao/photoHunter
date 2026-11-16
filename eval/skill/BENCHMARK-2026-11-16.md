<!-- copied from eval/results/bench-skill-2026-11-16T08-48-12-178Z.md; raw JSON is in eval/results (git-ignored) -->

# Skill benchmark 2026-11-16T08:48:12.162Z · openai · 10 samples × 2 reps

| Metric                                          | Baseline | Skill  |
| ----------------------------------------------- | -------- | ------ |
| Runs with errors                                | 1        | 2      |
| Non-ok AI calls (retries, cut-offs)             | 1        | 2      |
| Requirement checks passed (%)                   | 100.0    | 100.0  |
| Stage-rule problems (total)                     | 0        | 0      |
| Duration off target (avg %)                     | 0.0      | 6.3    |
| Clean stage handovers in one take (rate)        | 1.00     | 1.00   |
| Too-short shots (total)                         | 0        | 0      |
| Shots per plan                                  | 1.9      | 1.9    |
| Required criteria per plan                      | 4.9      | 7.9    |
| Required criteria with style adjectives (total) | 0        | 0      |
| Required criteria with a measurable cue (%)     | 73       | 61     |
| Plan notes per plan                             | 3.2      | 4.3    |
| Judge: requirements (1–5)                       | 2.67     | 2.87   |
| Judge: sequencing (1–5)                         | 4.87     | 4.73   |
| Judge: feasibility (1–5)                        | 3.13     | 3.40   |
| Judge: acceptance (1–5)                         | 2.00     | 3.40   |
| Interpret input tokens                          | 1055     | 1206   |
| Plan input tokens (incl. cached)                | 1727     | 3204   |
| Plan cached input tokens                        | 1290     | 2589   |
| Plan output tokens                              | 1047     | 1149   |
| Plan latency (s)                                | 21.2     | 81.6   |
| Cost per task, interpret + plan ($)             | 0.0223   | 0.0231 |

Judge preference (blind, order randomized): skill 15 · baseline 0 · tie 0
Judge cost (eval only): $0.1106

Judge reasons:

- lucky-en r1 (skill = B, preferred B): Both preserve the requested eight-second vertical daytime sequence with clear, continuous stages. However, both invent an 11 m starting position, a conflicting shooting direction, and mandatory buyer confirmation, while adding equipment and framing restrictions. These unsupported premises unnecessarily constrain execution. B is preferable because its acceptance checks are mostly more atomic and it
- lucky-zh r1 (skill = B, preferred B): 两案均保留8秒、竖屏、白天、稳定、全楼→慢推入口→左摇街道的核心要求，但未明确麦迪逊、威斯康星州，并引入买家已选机位、连续拍摄等额外限定。两案分段时长清楚且合计8秒，但从估算约51米处短时间慢推至入口中景的可行性仍未解决，现场提示不能替代验证。B允许现场选择镜头，执行更灵活；其验收项也大多拆成可观察的单项检查。A多项验收将方向、清晰度、稳定性、顺序、时长和画幅合并，难以逐项判定。
- hollywood-broll r1 (skill = A, preferred A): Both preserve the core request but unnecessarily prescribe a gimbal and standard color profile. A explicitly resolves its duplicate 15-second entries as one take, though that structure is needlessly confusing. Its site-dependent framing is conditional and its acceptance checks mostly test individual buyer constraints, but handheld capture lacks a check. B has a clearer 8+7-second sequence, but its
- venice-golden r1 (skill = B, preferred B): Both preserve the 10-second continuous palms-to-ocean right pan, golden hour, and recording specifications. Both incorrectly mandate horizontal orientation and assume a buyer-selected position. A further narrows the brief with mandatory opening boardwalk visibility, mirrorless/cinema equipment, and movement restrictions. B makes most additional technique guidance optional and allows a suitably log
- griffith-static r1 (skill = A, preferred A): Both clearly sequence two static, horizontal 5-second morning shots, wide then dome. Both add unrequested restrictions, including standard color and retaining one shooting position, and assume a buyer-selected position requiring confirmation. B additionally mandates the dome’s complete outline. A is preferred because its acceptance checks mostly isolate individual facts; B bundles multiple facts,,
- vague-coffee r1 (skill = B, preferred B): Both provide a practical single-shot, roughly 10-second coffee-shop intro, but impose unrequested horizontal framing and standard color. Both also introduce buyer-confirmation dependencies absent from the request. Their conditional location checks avoid assuming site access. B has clearer, single-fact acceptance checks; A bundles facts and uses subjective terms such as “clearly,” “steady,” and “we
- union-station-walk r1 (skill = B, preferred B): Both preserve the core request but add an unrequested standard color profile and buyer-specified shooting position. A further mandates framing and window prominence; B's optional pauses weaken the continuous walkthrough. Both sensibly require on-site access checks, though buyer-position confirmation introduces an unsupported dependency. B wins on acceptance: its checks are mostly atomic and buyer‑
- santa-monica-pier-zh r1 (skill = A, preferred A): 两案均明确横屏、日落、20秒及先远景后缓慢拉远的顺序，分段与时长清楚。但都擅加买家选定机位、稳定器、标准色彩模式及禁止变焦等限制；B也未明确落实圣莫尼卡码头这一地点。两案均安排现场核查，但后退能否逐渐露出海滩和人群仍未验证。A的验收项较独立；B多次将横屏与日落、连续性与时长、拉远与多个主体同框合并为一项，因此更难逐项判定。
- drone-redline r1 (skill = A, preferred A): Both clearly organize one continuous 10-second shot, but neither establishes a feasible authorized drone route at this restricted location. Both add unrequested horizontal orientation and standard color profile requirements. B further mandates clockwise movement, full lettering visibility, and steady altitude. A's acceptance checks are mostly atomic but omit sunset; B checks sunset but bundles the
- lucky-en r2 (skill = B, preferred B): Both clearly sequence the requested actions and allocate eight seconds. However, both invent a buyer-selected position, an 11 m distance, and a heading conflict requiring confirmation before publication. They also add equipment/color constraints and weaken the exact duration to approximately eight seconds in acceptance checks. These unsupported dependencies reduce requirements fidelity and execut�
- lucky-zh r2 (skill = A, preferred A): 两案均按整楼全景、缓慢前推、向左摇街道的顺序安排，分段时长合计8秒，但都额外限定连续录制、稳定器和禁止数码变焦，并引入买家未提供的指定机位及约51米距离。从该距离仅缓慢前移数秒便收紧至入口中景，缺乏可执行依据；提示现场确认并未解决这一问题。A的验收项大多拆分为单项，且明确要求成片8秒；B大量合并多个验收事实，并将时长放宽为“约8秒”。因此A更优。
- griffith-static r2 (skill = A, preferred A): Both preserve the two static 5-second shots, wide and dome views, horizontal framing, front-lawn location, and morning light. Both add unrequested restrictions, including standard color, visible lawn, and retaining the same shooting position. A has practical lens fallbacks and mostly single-fact acceptance checks, though its lawn-visibility requirement is extra. B assumes an available buyer onsite
- vague-coffee r2 (skill = B, preferred B): Both provide a coherent, executable single-shot intro near the requested duration, but add unrequested horizontal orientation, color-profile instructions, and buyer confirmation requirements. Both also refer to a buyer shooting position that was never supplied, though they condition access and viewpoints rather than assuming availability. B has better-separated acceptance checks. A combines facts,
- santa-monica-pier-zh r2 (skill = A, preferred A): 两案都未明确落实圣莫尼卡码头地点，并擅自加入买家已选机位、标准色彩模式及禁止数码变焦等限制。两案的5秒远景接15秒拉远均清楚连贯，也要求实地核实后退路线。A明确验收20秒，检查项较独立；B将时长放宽为约20秒，额外要求按应用方向且不得换位，并将多项事实及“日落氛围”等主观表述合并验收。A仍将自行分配的开场5秒列为必需，且缺少地点、日落时段的验收项。
- drone-redline r2 (skill = A, preferred A): Both clearly organize one continuous 10-second shot, but add unrequested horizontal orientation, standard color profile, and clockwise movement. B further narrows sunset to golden hour and requires the entire sign visible. Neither establishes an executable authorized drone route near the Hollywood sign; permission checks acknowledge rather than resolve feasibility, and drone equipment exceeds a na

## Additional measurements (computed from the raw JSON)

| Metric                                                             | Baseline      | Skill        |
| ------------------------------------------------------------------ | ------------- | ------------ |
| Plan latency, median (s)                                           | 19.7          | 21.1         |
| Plan latency, p90 (s)                                              | 25.6          | 34.1         |
| Required criteria bundling several facts                           | 16 / 83 (19%) | 3 / 126 (2%) |
| Required criteria weakening an exact value ("approximately", "约") | 6             | 3            |
| Optional (craft) criteria                                          | 6             | 5            |

Notes: the mean latency above is skewed by two 930–967 s stalls in the skill variant's second
round (one ended in an API error); they were not reproducible and are treated as infrastructure
outliers. One plan call per variant hit the 16 000-token output cap (runaway reasoning), a
pre-existing issue independent of the knowledge module. The judge is the same model family as
the planner and did not see the app's location context, so its "requirements" scores penalise
the buyer-selected position as invented; read them as relative, not absolute.
