import * as z from "zod";
import type { DirectionView } from "@/modules/task/direction";
import { InterpretOutput, planSchemaFor, type PlanOutput, type TaskSpec } from "@/modules/task/spec";
import type { AiLogger } from "./logger";
import {
  INTERPRET_BASE,
  INTERPRET_PROMPT_VERSION,
  INTERPRET_SYSTEM,
  PLAN_BASE,
  PLAN_PROMPT_VERSION,
  PLAN_SYSTEM,
  SCREEN_PROMPT_VERSION,
  SCREEN_SYSTEM,
} from "./prompts";
import { callStructured } from "./structured";
import type { StructuredTransport } from "./transport";

export type AiProvider = "openai" | "anthropic";

/** Planner: request interpretation and shot planning. Screener: cheap safety screen. */
export const PROVIDER_MODELS: Record<AiProvider, { planner: string; screener: string }> = {
  openai: { planner: "gpt-6.1-sol", screener: "gpt-6-luna" },
  anthropic: { planner: "claude-sonnet-5-5", screener: "claude-haiku-5-5" },
};

export const SafetyOutput = z.object({
  verdict: z.enum(["allow", "review", "reject"]),
  category: z.enum([
    "none",
    "private_individual",
    "privacy_intrusion",
    "minors",
    "sensitive_site",
    "illegal",
    "private_residence",
    "special_production",
    "unclear",
  ]),
  reason: z.string().trim().min(1).max(300),
});
export type SafetyOutput = z.infer<typeof SafetyOutput>;

/** Overall budget per call in ms, all attempts included; plan stays under its route's 120 s limit. */
export const BUDGET = { screen: 20_000, interpret: 60_000, plan: 110_000 } as const;

export type Lang = "en" | "zh";
const LANG_NAME: Record<Lang, string> = { en: "English", zh: "Simplified Chinese" };

export interface PlanContext {
  spec: TaskSpec;
  /** Decided by code; the plan must not contradict it. */
  direction: DirectionView;
  lang: Lang;
  location: {
    label: string;
    googleName: string | null;
    googleAddress: string | null;
    shootLat: number;
    shootLng: number;
    shootHeadingDeg: number | null;
    userNotes: string | null;
    /** Deterministic geometry from the shooting position to the target, when both are known. */
    toTarget: { bearingDeg: number; compass: string; distanceM: number } | null;
    streetView: "available" | "none" | "unknown";
  };
  /** Deterministic camera checks (estimates), one plain-English line each. */
  cameraChecks: string[];
}

export interface AiCallContext {
  logger: AiLogger;
  taskId?: string | null;
}

/** The single internal AI interface. Business code depends on this, not on the SDK. */
export interface AiService {
  readonly provider: AiProvider;
  screenRequest(requestText: string, ctx: AiCallContext): Promise<SafetyOutput>;
  interpretRequest(requestText: string, lang: Lang, ctx: AiCallContext): Promise<InterpretOutput>;
  planShots(input: PlanContext, ctx: AiCallContext): Promise<PlanOutput>;
}

const wrap = (tag: string, body: string) => `<${tag}>\n${body}\n</${tag}>`;

export function createAiService(
  transport: StructuredTransport,
  /** withoutKnowledge: base prompts only; used by the A/B benchmark as the baseline. */
  opts: { timeoutMs: number; provider: AiProvider; withoutKnowledge?: boolean },
): AiService {
  const interpretSystem = opts.withoutKnowledge ? INTERPRET_BASE : INTERPRET_SYSTEM;
  const planSystem = opts.withoutKnowledge ? PLAN_BASE : PLAN_SYSTEM;
  const tag = opts.withoutKnowledge ? "+base" : "";
  const MODELS = PROVIDER_MODELS[opts.provider];
  return {
    provider: opts.provider,
    screenRequest(requestText, ctx) {
      return callStructured(
        {
          operation: "screen_request",
          model: MODELS.screener,
          promptVersion: SCREEN_PROMPT_VERSION,
          system: SCREEN_SYSTEM,
          user: wrap("request", requestText),
          schema: SafetyOutput,
          maxTokens: 4_000,
          effort: "low",
          timeoutMs: opts.timeoutMs,
          deadlineMs: BUDGET.screen,
          taskId: ctx.taskId,
        },
        { transport, logger: ctx.logger },
      );
    },

    interpretRequest(requestText, lang, ctx) {
      return callStructured(
        {
          operation: "interpret_request",
          model: MODELS.planner,
          promptVersion: INTERPRET_PROMPT_VERSION + tag,
          system: interpretSystem,
          user: `Write human-readable fields in ${LANG_NAME[lang]}.\n\n${wrap("request", requestText)}`,
          schema: InterpretOutput,
          // A normal answer uses ~500–1,600 tokens including reasoning; hitting the cap means
          // runaway reasoning, which callStructured retries once at lower effort.
          maxTokens: 8_000,
          effort: "medium",
          timeoutMs: opts.timeoutMs,
          deadlineMs: BUDGET.interpret,
          taskId: ctx.taskId,
        },
        { transport, logger: ctx.logger },
      );
    },

    planShots(input, ctx) {
      const { spec, location: l } = input;
      const locationLines = [
        `Buyer's name for the place: ${l.label}`,
        l.googleName ? `Map result: ${l.googleName}${l.googleAddress ? `, ${l.googleAddress}` : ""}` : null,
        `Shooting position chosen by the buyer: ${l.shootLat.toFixed(6)}, ${l.shootLng.toFixed(6)}`,
        l.toTarget
          ? `From the shooting position the target is ${Math.round(l.toTarget.distanceM)} m away at bearing ${Math.round(l.toTarget.bearingDeg)}° (${l.toTarget.compass}).`
          : "Distance and bearing to the target are unknown.",
        `Street-level imagery near the shooting position: ${l.streetView}.`,
        l.userNotes ? `Buyer's notes: ${l.userNotes}` : null,
      ].filter(Boolean);

      const d = input.direction;
      const directionLine =
        d.status === "unresolved"
          ? `UNRESOLVED: the buyer's heading (${d.buyerHeadingDeg}°) conflicts with the estimated target bearing (${d.estimatedTargetBearingDeg}°) and the buyer has not confirmed either. Do not choose a direction. Describe placement and movement relative to the subject only, and say in planNotes that the buyer must confirm the shooting direction before the task can be published.`
          : d.actionableHeadingDeg !== null
            ? `Resolved by the buyer (${d.status === "acknowledged" ? "kept their heading after seeing the conflict" : d.actionableSource === "buyer" ? "their chosen heading" : "facing the estimated target"}): ${d.actionableHeadingDeg}°. The app shows this heading next to every shot; do not repeat or change it in shot text.`
            : "Unknown: describe placement relative to the subject.";
      const { shots: _s, planNotes: _p, provenance: _v, direction: _d, ...specForPrompt } = spec;
      return callStructured(
        {
          operation: "plan_shots",
          model: MODELS.planner,
          promptVersion: PLAN_PROMPT_VERSION + tag,
          system: planSystem,
          user: [
            `Write human-readable fields in ${LANG_NAME[input.lang]}.`,
            wrap("task_spec", JSON.stringify(specForPrompt, null, 2)),
            wrap("location", locationLines.join("\n")),
            wrap("shooting_direction", directionLine),
            wrap("camera_checks", input.cameraChecks.length ? input.cameraChecks.join("\n") : "None."),
          ].join("\n\n"),
          // The stage rules depend on this spec's requested sequence.
          schema: planSchemaFor(spec.sequence),
          maxTokens: 8_000,
          effort: "medium",
          timeoutMs: opts.timeoutMs,
          deadlineMs: BUDGET.plan,
          taskId: ctx.taskId,
        },
        { transport, logger: ctx.logger },
      );
    },
  };
}
