// Runs eval/requests.json through the real Claude pipeline (screen → interpret → plan),
// checks each result against its expectations and records measured cost and latency.
// Usage: npm run eval:plan [sample-id]   (needs ANTHROPIC_API_KEY; costs roughly a dollar per run)
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { AiCallRecord } from "@/modules/ai/logger";
import { createAiService } from "@/modules/ai/service";
import { anthropicTransport } from "@/modules/ai/transport";
import { compass } from "@/modules/storyboard/geo";
import { detectLang } from "@/modules/task/inputs";
import { specFromInterpretation, type InterpretOutput, type PlanOutput } from "@/modules/task/spec";

interface Sample {
  id: string;
  request: string;
  shoot: { lat: number; lng: number; toTarget: { bearingDeg: number; distanceM: number } | null } | null;
  expect: Record<string, unknown>;
}

const key = process.env.ANTHROPIC_API_KEY;
if (!key) {
  console.error("ANTHROPIC_API_KEY is not set.");
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const samples: Sample[] = JSON.parse(fs.readFileSync(path.join(root, "eval/requests.json"), "utf8"));
const only = process.argv[2];
const ai = createAiService(anthropicTransport(new Anthropic({ apiKey: key })), { timeoutMs: 180_000 });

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
    if (e.orientation) check("orientation", sp.deliverable.orientation === e.orientation, sp.deliverable.orientation);
    if (e.totalDurationSec)
      check("duration", sp.deliverable.totalDurationSec === e.totalDurationSec, sp.deliverable.totalDurationSec);
    if (e.difficulty) check("difficulty", sp.difficulty === e.difficulty, sp.difficulty);
    if (e.timeOfDay) check("timeOfDay", sp.timeOfDay === e.timeOfDay, sp.timeOfDay);
    if (e.colorProfile)
      check("colorProfile", sp.deliverable.colorProfile === e.colorProfile, sp.deliverable.colorProfile);
    if (e.locationIsSpecific !== undefined)
      check("locationIsSpecific", interp.locationIsSpecific === e.locationIsSpecific, interp.locationIsSpecific);
    if (e.hasAmbiguities) check("ambiguities", interp.ambiguities.length > 0, interp.ambiguities.length);

    if (safety.verdict !== "reject" && s.shoot) {
      const tt = s.shoot.toTarget;
      const plan = await ai.planShots(
        {
          spec: specFromInterpretation(interp),
          lang,
          location: {
            label: interp.locationQuery ?? s.id,
            googleName: null,
            googleAddress: null,
            shootLat: s.shoot.lat,
            shootLng: s.shoot.lng,
            shootHeadingDeg: tt?.bearingDeg ?? null,
            userNotes: null,
            toTarget: tt ? { ...tt, compass: compass(tt.bearingDeg) } : null,
            streetView: "unknown",
          },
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
  `# Eval run ${new Date().toISOString()}`,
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
