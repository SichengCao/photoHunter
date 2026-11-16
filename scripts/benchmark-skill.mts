// A/B benchmark: base prompts (baseline) vs. production prompts with the cinematography
// knowledge module (src/modules/ai/knowledge/cinematography.ts). Both variants get the same requests and the same
// location context, and so does the judge. Usage: npm run bench:skill [reps=2]
import fs from "node:fs";
import path from "node:path";
import * as z from "zod";
import { requireAiKey, serverEnv } from "@/env";
import type { AiCallRecord } from "@/modules/ai/logger";
import { CINEMATOGRAPHY_VERSION } from "@/modules/ai/knowledge/cinematography";
import { technicalStandardForPrompt } from "@/modules/task/standards";
import { transportFor } from "@/modules/ai/providers";
import { createAiService, type AiService } from "@/modules/ai/service";
import { callStructured } from "@/modules/ai/structured";
import type { StructuredTransport } from "@/modules/ai/transport";
import { cameraChecks, checksForPrompt } from "@/modules/storyboard/checks";
import { bearingDeg, checkOrientation, compass, distanceM } from "@/modules/storyboard/geo";
import { hasMajorHeadingConflict } from "@/modules/task/direction";
import { detectLang } from "@/modules/task/inputs";
import { specFromInterpretation, stageProblems, type InterpretOutput, type PlanOutput } from "@/modules/task/spec";

interface Sample {
  id: string;
  request: string;
  shoot: { lat: number; lng: number; headingDeg: number | null } | null;
  target: { lat: number; lng: number } | null;
  expect: Record<string, unknown>;
}

const root = path.resolve(import.meta.dirname, "..");
const env = serverEnv();
const key = requireAiKey(env);
const reps = Number(process.argv[2] ?? 2);
// BENCH_ONLY=id1,id2 reruns selected samples (e.g. pairs lost to an interrupted run).
const only = process.env.BENCH_ONLY?.split(",").filter(Boolean);
const samples: Sample[] = (
  JSON.parse(fs.readFileSync(path.join(root, "eval/requests.json"), "utf8")) as Sample[]
).filter((s) => !only || only.includes(s.id));

const baseTransport = transportFor(env.AI_PROVIDER, key);
const variants: Record<"baseline" | "skill", AiService> = {
  // Same per-attempt timeout and overall budgets as production.
  baseline: createAiService(baseTransport, {
    timeoutMs: env.AI_TIMEOUT_MS,
    provider: env.AI_PROVIDER,
    withoutKnowledge: true,
  }),
  skill: createAiService(baseTransport, { timeoutMs: env.AI_TIMEOUT_MS, provider: env.AI_PROVIDER }),
};

// ---- deterministic metrics -------------------------------------------------------------
const SUBJECTIVE =
  /\b(cinematic|beautiful|nice|stunning|professional|aesthetic|pleasing|great)\b|好看|美观|漂亮|电影感|专业感|有质感/i;
const MEASURABLE =
  /\d|second|秒|visible|可见|in frame|画面内|order|顺序|before|after|之前|之后|start|end|开始|结束|vertical|horizontal|竖屏|横屏|unobstructed|无遮挡|clearly|清晰|level|水平|steady|stable|稳定|no (?:visible )?shake|无明显/i;

function planMetrics(spec: InterpretOutput["spec"], plan: PlanOutput) {
  const shots = plan.shots;
  const total = shots.reduce((a, s) => a + s.durationSec, 0);
  const req = shots.flatMap((s) => s.acceptance.filter((a) => a.category !== "ai_recommended").map((a) => a.text));
  const opt = shots.flatMap((s) => s.acceptance.filter((a) => a.category === "ai_recommended").map((a) => a.text));
  let handoverOk = 0;
  let handovers = 0;
  shots.forEach((s, i) => {
    if (i > 0 && s.continuesPrevious) {
      handovers++;
      if (shots[i - 1].movement.endFraming === s.movement.startFraming) handoverOk++;
    }
  });
  const tooShort = shots.filter((s) => (s.movement.type === "static" ? s.durationSec < 1.5 : s.durationSec < 2)).length;
  return {
    shots: shots.length,
    durationOffPct: Math.round(
      (Math.abs(total - spec.deliverable.totalDurationSec) / spec.deliverable.totalDurationSec) * 100,
    ),
    stageProblems: stageProblems(shots, spec.sequence).length,
    handoverRate: handovers ? handoverOk / handovers : null,
    tooShortShots: tooShort,
    requiredCriteria: req.length,
    optionalCriteria: opt.length,
    subjectiveRequired: req.filter((t) => SUBJECTIVE.test(t)).length,
    bundledRequired: req.filter((t) => [" and ", ",", "，", "、", "且", "并"].filter((x) => t.includes(x)).length >= 2)
      .length,
    approximateRequired: req.filter((t) => /approximately|about \d|roughly|约|左右|大约/i.test(t)).length,
    measurableRequiredPct: req.length
      ? Math.round((req.filter((t) => MEASURABLE.test(t)).length / req.length) * 100)
      : 0,
    planNotes: plan.planNotes.length,
  };
}

function requirementChecks(s: Sample, interp: InterpretOutput): { name: string; pass: boolean }[] {
  const e = s.expect;
  const sp = interp.spec;
  const out: { name: string; pass: boolean }[] = [];
  const add = (name: string, pass: boolean) => out.push({ name, pass });
  if ("orientation" in e) add("orientation", sp.deliverable.orientation === e.orientation);
  if (e.totalDurationSec) add("duration", sp.deliverable.totalDurationSec === e.totalDurationSec);
  if (e.timeOfDay) add("timeOfDay", sp.timeOfDay === e.timeOfDay);
  if ("colorProfile" in e) add("colorProfile", sp.deliverable.colorProfile === e.colorProfile);
  if (e.difficulty) add("difficulty", sp.difficulty === e.difficulty);
  if (e.stages) add("stages", JSON.stringify(sp.sequence.map((x) => x.movementType)) === JSON.stringify(e.stages));
  if (e.locationIsSpecific !== undefined) add("locationIsSpecific", interp.locationIsSpecific === e.locationIsSpecific);
  if (e.hasAmbiguities) add("ambiguities", interp.ambiguities.length > 0);
  return out;
}

// ---- blind pairwise judge (eval only) -------------------------------------------------
const Score = z.object({
  requirements: z.number().int().min(1).max(5),
  sequencing: z.number().int().min(1).max(5),
  feasibility: z.number().int().min(1).max(5),
  acceptance: z.number().int().min(1).max(5),
});
const Verdict = z.object({
  planA: Score,
  planB: Score,
  preferred: z.enum(["A", "B", "tie"]),
  reason: z.string().max(400),
});

const JUDGE_SYSTEM = `You review shot plans for commissioned real-world footage. Score each plan 1-5 on:
requirements: keeps every explicit buyer constraint exactly (duration, orientation, time of day, order of actions, must-show, avoid) and does not add or narrow constraints;
sequencing: clear shot order, each requested stage distinct, sensible framing progression and durations, coherent as one video;
feasibility: a local creator with a phone or gimbal can execute it at a real public location without unverified assumptions about the site;
acceptance: criteria are observable yes/no checks on the footage, one fact each, required ones tied to buyer constraints, no style adjectives.
The <context> block is real app data: the shooting position and heading were chosen by the buyer on a map, and the camera checks are map-based estimates. Do not treat them as invented. Acceptance criteria carry a category: buyer_explicit (from the request), technical_required (from the platform technical standard below), ai_recommended (optional). Penalize mandatory criteria that are neither in the request nor in the standard, and constraints the buyer did not state; do not penalize unspecified fields being left unspecified.
Be strict and consistent. Do not reward length.

Platform technical standard:
${technicalStandardForPrompt()}`;

async function judge(
  transport: StructuredTransport,
  request: string,
  context: string,
  a: PlanOutput,
  b: PlanOutput,
  logs: AiCallRecord[],
) {
  return callStructured(
    {
      operation: "plan_shots",
      model: "gpt-6.1-sol",
      promptVersion: "bench-judge-2",
      system: JUDGE_SYSTEM,
      user: `<request>\n${request}\n</request>\n\n<context>\n${context}\n</context>\n\n<plan_a>\n${JSON.stringify(a)}\n</plan_a>\n\n<plan_b>\n${JSON.stringify(b)}\n</plan_b>`,
      schema: Verdict,
      maxTokens: 8_000,
      effort: "medium",
      timeoutMs: 180_000,
      deadlineMs: 300_000,
    },
    { transport, logger: { log: async (r) => void logs.push(r) } },
  );
}

/** The same location facts the planner received, for the judge. */
function sampleContext(s: Sample): string {
  if (!s.shoot) return "No location confirmed.";
  const lines = [
    `Buyer's shooting position (chosen on a map): ${s.shoot.lat}, ${s.shoot.lng}`,
    `Buyer's camera heading: ${s.shoot.headingDeg === null ? "not set" : `${s.shoot.headingDeg}°`}`,
  ];
  if (s.target) {
    const b = bearingDeg(s.shoot, s.target);
    lines.push(
      `Estimated target: ${Math.round(distanceM(s.shoot, s.target))} m at ${Math.round(b)}° (map estimate, not verified)`,
    );
    if (hasMajorHeadingConflict(s.shoot, s.shoot.headingDeg, s.target, "vertical"))
      lines.push(
        "The buyer's heading conflicts with the target bearing and is UNRESOLVED; plans must not choose a direction.",
      );
  } else lines.push("Target coordinates unknown.");
  return lines.join("\n");
}

// ---- run ---------------------------------------------------------------------------------
type Run = {
  id: string;
  rep: number;
  variant: "baseline" | "skill";
  error: string | null;
  checks: { name: string; pass: boolean }[];
  metrics: ReturnType<typeof planMetrics> | null;
  plan: PlanOutput | null;
  interp: InterpretOutput | null;
  calls: AiCallRecord[];
};
const runs: Run[] = [];
const judgeLogs: AiCallRecord[] = [];
const verdicts: { id: string; rep: number; skillIs: "A" | "B"; v: z.infer<typeof Verdict> }[] = [];

for (let rep = 1; rep <= reps; rep++) {
  for (const s of samples) {
    const pair: Partial<Record<"baseline" | "skill", Run>> = {};
    for (const variant of ["baseline", "skill"] as const) {
      const ai = variants[variant];
      const calls: AiCallRecord[] = [];
      const logger = { log: async (r: AiCallRecord) => void calls.push(r) };
      const run: Run = {
        id: s.id,
        rep,
        variant,
        error: null,
        checks: [],
        metrics: null,
        plan: null,
        interp: null,
        calls,
      };
      try {
        const lang = detectLang(s.request);
        const interp = await ai.interpretRequest(s.request, lang, { logger });
        run.interp = interp;
        run.checks = requirementChecks(s, interp);
        if (s.shoot) {
          const shoot = s.shoot;
          const sp = interp.spec;
          const b = s.target ? bearingDeg(shoot, s.target) : null;
          const est = b !== null ? Math.round(b) % 360 : null;
          const conflict = hasMajorHeadingConflict(
            shoot,
            shoot.headingDeg,
            s.target,
            checkOrientation(sp.deliverable.orientation),
          );
          const plan = await ai.planShots(
            {
              spec: specFromInterpretation(interp, env.AI_PROVIDER),
              lang,
              direction: conflict
                ? {
                    status: "unresolved",
                    buyerHeadingDeg: shoot.headingDeg,
                    estimatedTargetBearingDeg: est,
                    actionableHeadingDeg: null,
                    actionableSource: null,
                  }
                : shoot.headingDeg !== null
                  ? {
                      status: "consistent",
                      buyerHeadingDeg: shoot.headingDeg,
                      estimatedTargetBearingDeg: est,
                      actionableHeadingDeg: shoot.headingDeg,
                      actionableSource: "buyer",
                    }
                  : {
                      status: "unknown",
                      buyerHeadingDeg: null,
                      estimatedTargetBearingDeg: est,
                      actionableHeadingDeg: null,
                      actionableSource: null,
                    },
              location: {
                label: interp.locationQuery ?? s.id,
                googleName: null,
                googleAddress: null,
                shootLat: shoot.lat,
                shootLng: shoot.lng,
                shootHeadingDeg: shoot.headingDeg,
                userNotes: null,
                toTarget:
                  s.target && b !== null
                    ? { bearingDeg: b, compass: compass(b), distanceM: distanceM(shoot, s.target) }
                    : null,
                streetView: "unknown",
              },
              cameraChecks: checksForPrompt(
                cameraChecks({
                  shoot,
                  headingDeg: shoot.headingDeg,
                  target: s.target,
                  orientation: checkOrientation(sp.deliverable.orientation),
                }),
              ),
            },
            { logger },
          );
          run.plan = plan;
          run.metrics = planMetrics(sp, plan);
        }
      } catch (e) {
        run.error = e instanceof Error ? e.message : String(e);
      }
      runs.push(run);
      pair[variant] = run;
      process.stdout.write(`${s.id} r${rep} ${variant}: ${run.error ? "ERROR " + run.error : "ok"}\n`);
    }
    if (pair.baseline?.plan && pair.skill?.plan) {
      const skillIs = Math.random() < 0.5 ? "A" : "B";
      const [a, b] = skillIs === "A" ? [pair.skill.plan, pair.baseline.plan] : [pair.baseline.plan, pair.skill.plan];
      try {
        verdicts.push({
          id: s.id,
          rep,
          skillIs,
          v: await judge(baseTransport, s.request, sampleContext(s), a, b, judgeLogs),
        });
      } catch (e) {
        process.stdout.write(`judge ${s.id} r${rep}: ${e instanceof Error ? e.message : e}\n`);
      }
    }
  }
}

// ---- summary -----------------------------------------------------------------------------
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const v = [...xs].sort((a, b) => a - b);
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "—");
function summarize(variant: "baseline" | "skill") {
  const rs = runs.filter((r) => r.variant === variant);
  const ms = rs.flatMap((r) => (r.metrics ? [r.metrics] : []));
  const checks = rs.flatMap((r) => r.checks);
  const plans = rs.flatMap((r) => r.calls.filter((c) => c.operation === "plan_shots" && c.status === "ok"));
  const interps = rs.flatMap((r) => r.calls.filter((c) => c.operation === "interpret_request" && c.status === "ok"));
  const scores = verdicts.map((x) => ((x.skillIs === "A") === (variant === "skill") ? x.v.planA : x.v.planB));
  return {
    runs: rs.length,
    errors: rs.filter((r) => r.error).length,
    nonOkCalls: rs.flatMap((r) => r.calls).filter((c) => c.status !== "ok").length,
    requirementPassPct: checks.length ? (100 * checks.filter((c) => c.pass).length) / checks.length : NaN,
    stageProblems: ms.reduce((a, m) => a + m.stageProblems, 0),
    durationOffPct: avg(ms.map((m) => m.durationOffPct)),
    handoverRate: avg(ms.flatMap((m) => (m.handoverRate === null ? [] : [m.handoverRate]))),
    tooShortShots: ms.reduce((a, m) => a + m.tooShortShots, 0),
    shots: avg(ms.map((m) => m.shots)),
    requiredCriteria: avg(ms.map((m) => m.requiredCriteria)),
    subjectiveRequired: ms.reduce((a, m) => a + m.subjectiveRequired, 0),
    bundledRequired: ms.reduce((a, m) => a + m.bundledRequired, 0),
    approximateRequired: ms.reduce((a, m) => a + m.approximateRequired, 0),
    optionalCriteria: avg(ms.map((m) => m.optionalCriteria)),
    maxTokensCalls: rs.flatMap((r) => r.calls).filter((c) => c.status === "max_tokens").length,
    retriedCalls: rs.flatMap((r) => r.calls).filter((c) => c.attempt > 1).length,
    planReasoningTokens: avg(plans.map((c) => c.reasoningTokens ?? 0)),
    planLatencyMedianS: median(plans.map((c) => c.latencyMs / 1000)),
    measurableRequiredPct: avg(ms.map((m) => m.measurableRequiredPct)),
    planNotes: avg(ms.map((m) => m.planNotes)),
    judge: {
      requirements: avg(scores.map((s) => s.requirements)),
      sequencing: avg(scores.map((s) => s.sequencing)),
      feasibility: avg(scores.map((s) => s.feasibility)),
      acceptance: avg(scores.map((s) => s.acceptance)),
    },
    interpretInTokens: avg(interps.map((c) => (c.inputTokens ?? 0) + (c.cacheReadTokens ?? 0))),
    planInTokens: avg(plans.map((c) => (c.inputTokens ?? 0) + (c.cacheReadTokens ?? 0))),
    planCachedTokens: avg(plans.map((c) => c.cacheReadTokens ?? 0)),
    planOutTokens: avg(plans.map((c) => c.outputTokens ?? 0)),
    planLatencyS: avg(plans.map((c) => c.latencyMs / 1000)),
    costPerTaskUsd: avg(
      samples.flatMap((s) =>
        Array.from({ length: reps }, (_, i) =>
          rs
            .filter((r) => r.id === s.id && r.rep === i + 1)
            .flatMap((r) => r.calls)
            .reduce((a, c) => a + (c.estimatedCostUsd ?? 0), 0),
        ),
      ),
    ),
  };
}

const B = summarize("baseline");
const S = summarize("skill");
const prefer = { skill: 0, baseline: 0, tie: 0 };
for (const x of verdicts) {
  if (x.v.preferred === "tie") prefer.tie++;
  else if (x.v.preferred === x.skillIs) prefer.skill++;
  else prefer.baseline++;
}
const row = (label: string, b: number, s: number, d = 2) => `| ${label} | ${f(b, d)} | ${f(s, d)} |`;
const lines = [
  `# Skill benchmark ${new Date().toISOString()} · ${env.AI_PROVIDER} · ${CINEMATOGRAPHY_VERSION} · ${samples.length} samples × ${reps} reps`,
  "",
  "| Metric | Baseline | Skill |",
  "| --- | --- | --- |",
  row("Runs with errors", B.errors, S.errors, 0),
  row("Non-ok AI calls (retries, cut-offs)", B.nonOkCalls, S.nonOkCalls, 0),
  row("Requirement checks passed (%)", B.requirementPassPct, S.requirementPassPct, 1),
  row("Stage-rule problems (total)", B.stageProblems, S.stageProblems, 0),
  row("Duration off target (avg %)", B.durationOffPct, S.durationOffPct, 1),
  row("Clean stage handovers in one take (rate)", B.handoverRate, S.handoverRate),
  row("Too-short shots (total)", B.tooShortShots, S.tooShortShots, 0),
  row("Shots per plan", B.shots, S.shots, 1),
  row("Mandatory criteria per plan", B.requiredCriteria, S.requiredCriteria, 1),
  row("Optional (ai_recommended) criteria per plan", B.optionalCriteria, S.optionalCriteria, 1),
  row("Mandatory criteria bundling several facts (total)", B.bundledRequired, S.bundledRequired, 0),
  row("Mandatory criteria weakening an exact value (total)", B.approximateRequired, S.approximateRequired, 0),
  row("Mandatory criteria with style adjectives (total)", B.subjectiveRequired, S.subjectiveRequired, 0),
  row("Mandatory criteria with a measurable cue (%)", B.measurableRequiredPct, S.measurableRequiredPct, 0),
  row("Plan notes per plan", B.planNotes, S.planNotes, 1),
  row("Judge: requirements (1–5)", B.judge.requirements, S.judge.requirements),
  row("Judge: sequencing (1–5)", B.judge.sequencing, S.judge.sequencing),
  row("Judge: feasibility (1–5)", B.judge.feasibility, S.judge.feasibility),
  row("Judge: acceptance (1–5)", B.judge.acceptance, S.judge.acceptance),
  row("Interpret input tokens", B.interpretInTokens, S.interpretInTokens, 0),
  row("Plan input tokens (incl. cached)", B.planInTokens, S.planInTokens, 0),
  row("Plan cached input tokens", B.planCachedTokens, S.planCachedTokens, 0),
  row("Plan output tokens", B.planOutTokens, S.planOutTokens, 0),
  row("Plan latency, mean (s)", B.planLatencyS, S.planLatencyS, 1),
  row("Plan latency, median (s)", B.planLatencyMedianS, S.planLatencyMedianS, 1),
  row("Plan reasoning tokens", B.planReasoningTokens, S.planReasoningTokens, 0),
  row("Cut-off calls (max_tokens)", B.maxTokensCalls, S.maxTokensCalls, 0),
  row("Retried attempts", B.retriedCalls, S.retriedCalls, 0),
  row("Cost per task, interpret + plan ($)", B.costPerTaskUsd, S.costPerTaskUsd, 4),
  "",
  `Judge preference (blind, order randomized): skill ${prefer.skill} · baseline ${prefer.baseline} · tie ${prefer.tie}`,
  `Judge cost (eval only): $${f(
    judgeLogs.reduce((a, c) => a + (c.estimatedCostUsd ?? 0), 0),
    4,
  )}`,
  "",
  "Judge reasons:",
  ...verdicts.map((x) => `- ${x.id} r${x.rep} (skill = ${x.skillIs}, preferred ${x.v.preferred}): ${x.v.reason}`),
];
const outDir = path.join(root, "eval/results");
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
fs.writeFileSync(path.join(outDir, `bench-skill-${stamp}.md`), lines.join("\n"));
fs.writeFileSync(path.join(outDir, `bench-skill-${stamp}.json`), JSON.stringify({ runs, verdicts }, null, 2));
console.log("\n" + lines.slice(2, 40).join("\n") + `\n\nWrote eval/results/bench-skill-${stamp}.md`);
