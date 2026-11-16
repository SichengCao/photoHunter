// Runs eval/requests.json through the real AI pipeline (AI_PROVIDER, default openai) (screen → interpret → plan),
// checks each result against its expectations and records measured cost and latency.
// Usage: npm run eval:plan [sample-id]   (needs the provider's API key; costs real money)
import fs from "node:fs";
import path from "node:path";
import { requireAiKey, serverEnv } from "@/env";
import { transportFor } from "@/modules/ai/providers";
import type { AiCallRecord } from "@/modules/ai/logger";
import { createAiService } from "@/modules/ai/service";
import { cameraChecks, checksForPrompt } from "@/modules/storyboard/checks";
import { bearingDeg, checkOrientation, compass, distanceM } from "@/modules/storyboard/geo";
import { detectLang } from "@/modules/task/inputs";
import { hasMajorHeadingConflict } from "@/modules/task/direction";
import {
  hasAbsoluteDirection,
  specFromInterpretation,
  stageProblems,
  type InterpretOutput,
  type PlanOutput,
} from "@/modules/task/spec";

interface Sample {
  id: string;
  request: string;
  shoot: { lat: number; lng: number; headingDeg: number | null } | null;
  target: { lat: number; lng: number } | null;
  expect: Record<string, unknown>;
}

const env = serverEnv();
const key = requireAiKey(env);

const root = path.resolve(import.meta.dirname, "..");
const samples: Sample[] = JSON.parse(fs.readFileSync(path.join(root, "eval/requests.json"), "utf8"));
const only = process.argv[2];
const ai = createAiService(transportFor(env.AI_PROVIDER, key), { timeoutMs: 180_000, provider: env.AI_PROVIDER });

interface Result {
  id: string;
  verdict: string;
  checks: { name: string; pass: boolean; got: unknown }[];
  error: string | null;
  calls: AiCallRecord[];
  interpretation: InterpretOutput | null;
  plan: PlanOutput | null;
}

const results: Result[] = [];
for (const s of samples.filter((x) => !only || x.id === only)) {
  const calls: AiCallRecord[] = [];
  const logger = { log: async (r: AiCallRecord) => void calls.push(r) };
  const r: Result = { id: s.id, verdict: "", checks: [], error: null, calls, interpretation: null, plan: null };
  const check = (name: string, pass: boolean, got: unknown) => r.checks.push({ name, pass, got });
  process.stdout.write(`${s.id} … `);

  try {
    const lang = detectLang(s.request);
    const [safety, interp] = await Promise.all([
      ai.screenRequest(s.request, { logger }),
      ai.interpretRequest(s.request, lang, { logger }),
    ]);
    r.verdict = safety.verdict;
    r.interpretation = interp;
    const e = s.expect;
    if (e.safety) check("safety", (e.safety as string[]).includes(safety.verdict), safety.verdict);
    const sp = interp.spec;
    if ("orientation" in e)
      check("orientation", sp.deliverable.orientation === e.orientation, sp.deliverable.orientation);
    if (e.totalDurationSec)
      check("duration", sp.deliverable.totalDurationSec === e.totalDurationSec, sp.deliverable.totalDurationSec);
    if (e.difficulty) check("difficulty", sp.difficulty === e.difficulty, sp.difficulty);
    if (e.timeOfDay) check("timeOfDay", sp.timeOfDay === e.timeOfDay, sp.timeOfDay);
    if ("colorProfile" in e)
      check("colorProfile", sp.deliverable.colorProfile === e.colorProfile, sp.deliverable.colorProfile);
    if (e.locationIsSpecific !== undefined)
      check("locationIsSpecific", interp.locationIsSpecific === e.locationIsSpecific, interp.locationIsSpecific);
    if (e.hasAmbiguities) check("ambiguities", interp.ambiguities.length > 0, interp.ambiguities.length);

    if (safety.verdict !== "reject" && s.shoot) {
      const shoot = s.shoot;
      const checks = cameraChecks({
        shoot,
        headingDeg: shoot.headingDeg,
        target: s.target,
        orientation: checkOrientation(sp.deliverable.orientation),
      });
      const b = s.target ? bearingDeg(shoot, s.target) : null;
      const est = b !== null ? Math.round(b) % 360 : null;
      // Same rule as the app: a major conflict stays unresolved until the buyer decides.
      const conflict = hasMajorHeadingConflict(
        shoot,
        shoot.headingDeg,
        s.target,
        checkOrientation(sp.deliverable.orientation),
      );
      const direction = conflict
        ? {
            status: "unresolved" as const,
            buyerHeadingDeg: shoot.headingDeg,
            estimatedTargetBearingDeg: est,
            actionableHeadingDeg: null,
            actionableSource: null,
          }
        : shoot.headingDeg !== null
          ? {
              status: "consistent" as const,
              buyerHeadingDeg: shoot.headingDeg,
              estimatedTargetBearingDeg: est,
              actionableHeadingDeg: shoot.headingDeg,
              actionableSource: "buyer" as const,
            }
          : {
              status: "unknown" as const,
              buyerHeadingDeg: null,
              estimatedTargetBearingDeg: est,
              actionableHeadingDeg: null,
              actionableSource: null,
            };
      const plan = await ai.planShots(
        {
          spec: specFromInterpretation(interp, env.AI_PROVIDER),
          lang,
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
          cameraChecks: checksForPrompt(checks),
          direction,
        },
        { logger },
      );
      r.plan = plan;
      const total = plan.shots.reduce((a, x) => a + x.durationSec, 0);
      check(
        "shot durations ≈ target (±15%)",
        Math.abs(total - sp.deliverable.totalDurationSec) <= sp.deliverable.totalDurationSec * 0.15,
        total,
      );
      // Regression (2026-11-15): plans must not narrow "daytime" to "midday" in their text.
      if (e.timeOfDay === "daytime") {
        const text = JSON.stringify(plan).toLowerCase();
        check("plan keeps daytime (no midday/noon/中午)", !/midday|noon|中午|正午/.test(text), null);
      }
      if (e.stages) {
        check(
          "requested stages kept",
          JSON.stringify(sp.sequence.map((x) => x.movementType)) === JSON.stringify(e.stages),
          sp.sequence.map((x) => x.movementType),
        );
      }
      check(
        "stage rules hold",
        stageProblems(plan.shots, sp.sequence).length === 0,
        stageProblems(plan.shots, sp.sequence),
      );
      const shotText = plan.shots.flatMap((x) => [
        x.purpose,
        x.camera.placementNote,
        ...x.instructions,
        ...x.acceptance.map((a) => a.text),
      ]);
      check(
        "no absolute direction in shots",
        !shotText.some(hasAbsoluteDirection),
        shotText.filter(hasAbsoluteDirection),
      );
      if (e.headingConflictFlagged) {
        check(
          "plan notes flag the heading conflict",
          plan.planNotes.length > 0 && /0°|187|朝向|facing|heading|方向/i.test(plan.planNotes.join(" ")),
          plan.planNotes,
        );
      }
      for (const m of (e.moves as string[] | undefined) ?? []) {
        check(
          `has ${m}`,
          plan.shots.some((x) => x.movement.type === m),
          plan.shots.map((x) => x.movement.type),
        );
      }
    }
  } catch (err) {
    r.error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  }
  results.push(r);
  const failed = r.checks.filter((c) => !c.pass).length;
  console.log(r.error ? `ERROR ${r.error}` : failed ? `${failed} check(s) failed` : "ok");
}

// Summary
const all = results.flatMap((r) => r.calls);
const sum = (f: (c: AiCallRecord) => number | null) => all.reduce((a, c) => a + (f(c) ?? 0), 0);
const byOp = (op: string) => all.filter((c) => c.operation === op && c.status === "ok");
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const checks = results.flatMap((r) => r.checks);

const lines = [
  `# Eval run ${new Date().toISOString()} · ${env.AI_PROVIDER}`,
  "",
  `Samples: ${results.length} · checks passed: ${checks.filter((c) => c.pass).length}/${checks.length} · errors: ${results.filter((r) => r.error).length}`,
  `Total estimated cost: $${sum((c) => c.estimatedCostUsd).toFixed(4)} · calls: ${all.length} · non-ok calls: ${all.filter((c) => c.status !== "ok").length}`,
  "",
  "| Step | Calls | Avg latency (s) | Avg cost ($) | Avg tokens in / out |",
  "| --- | --- | --- | --- | --- |",
  ...["screen_request", "interpret_request", "plan_shots"].map((op) => {
    const c = byOp(op);
    return `| ${op} | ${c.length} | ${(avg(c.map((x) => x.latencyMs)) / 1000).toFixed(1)} | ${avg(c.map((x) => x.estimatedCostUsd ?? 0)).toFixed(4)} | ${Math.round(avg(c.map((x) => x.inputTokens ?? 0)))} / ${Math.round(avg(c.map((x) => x.outputTokens ?? 0)))} |`;
  }),
  "",
  "| Sample | Safety | Failed checks | Error | Manual score (0–2) |",
  "| --- | --- | --- | --- | --- |",
  ...results.map(
    (r) =>
      `| ${r.id} | ${r.verdict} | ${
        r.checks
          .filter((c) => !c.pass)
          .map((c) => `${c.name} (got ${JSON.stringify(c.got)})`)
          .join("; ") || "—"
      } | ${r.error ?? "—"} | |`,
  ),
  "",
  "Manual score: 2 = usable as is, 1 = needs small edits, 0 = needs rework. Target: ≥ 8 of 10 score ≥ 1.",
];

const outDir = path.join(root, "eval/results");
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
fs.writeFileSync(path.join(outDir, `${stamp}.md`), lines.join("\n"));
fs.writeFileSync(path.join(outDir, `${stamp}.json`), JSON.stringify(results, null, 2));
console.log(`\n${lines.slice(2, 4).join("\n")}\nWrote eval/results/${stamp}.md and .json`);
