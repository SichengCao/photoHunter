// Display helpers shared by the editor views. Everything is derived from the structured spec.
import type { MessageKey } from "@/lib/i18n/dict";
import type { MovementParams, TaskSpec } from "@/modules/task/spec";
import type { Issue } from "@/modules/task/validate";

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function moveLabel(t: T, m: MovementParams): string {
  return [t(`move.${m.type}`), m.direction !== "none" ? t(`dir.${m.direction}`) : "", t(`speed.${m.speed}`)]
    .filter(Boolean)
    .join(" · ");
}

export function moveSummary(t: T, m: MovementParams): string {
  return `${moveLabel(t, m)} · ${t(`framing.${m.startFraming}`)} → ${t(`framing.${m.endFraming}`)}`;
}

/** The task-level fields an issue or a diff can name, with their labels. */
const FIELD_KEYS: Record<string, MessageKey> = {
  orientation: "task.orientation",
  totalDurationSec: "task.duration",
  resolution: "task.resolution",
  frameRate: "task.frameRate",
  colorProfile: "task.color",
  timeOfDay: "task.time",
  equipment: "task.equipment",
  mustHave: "task.mustHave",
  avoid: "task.avoid",
  subjects: "task.subjects",
  sequence: "task.sequence",
  difficulty: "task.difficulty",
  title: "field.title",
  summary: "field.summary",
};

export const fieldLabel = (t: T, path: string) => {
  const k = FIELD_KEYS[path.replace(/^deliverable\./, "")];
  return k ? t(k) : path;
};

/** A task-level value as the buyer reads it. */
export function fieldValue(t: T, path: string, v: unknown): string {
  const f = path.replace(/^deliverable\./, "");
  if (v === null || v === undefined) return t("unspecified");
  if (Array.isArray(v)) {
    if (f === "sequence")
      return (v as TaskSpec["sequence"]).map((s, i) => `${i + 1}. ${s.description}`).join("; ") || t("common.none");
    return v.length ? v.join("; ") : t("common.none");
  }
  switch (f) {
    case "orientation":
      return t(`orientation.${v as "vertical"}`);
    case "timeOfDay":
      return t(`time.${v as "any"}`);
    case "equipment":
      return t(`equipment.${v as "gimbal"}`);
    case "colorProfile":
      return t(`color.${v as "log"}`);
    case "totalDurationSec":
      return `${v} s`;
    case "resolution":
    case "frameRate":
      return v === "any" ? t("any") : f === "frameRate" ? `${v} fps` : String(v);
    default:
      return String(v);
  }
}

/** Localized text for a validation issue. */
export function issueText(t: T, i: Issue): string {
  const p = { ...(i.params ?? {}) } as Record<string, string | number>;
  const move = (k: string) => {
    if (typeof p[k] === "string") p[k] = t(`move.${p[k] as "pan"}`);
  };
  const framing = (k: string) => {
    if (typeof p[k] === "string") p[k] = t(`framing.${p[k] as "wide"}`);
  };
  switch (i.code) {
    case "direction_mismatch":
      move("type");
      p.direction = t(`dir.${p.direction as "left"}`) || String(p.direction);
      break;
    case "framing_rule":
      move("type");
      framing("start");
      framing("end");
      break;
    case "stage_movement":
      move("want");
      move("got");
      break;
    case "instructions_review":
      move("from");
      move("to");
      break;
    case "constraint_changed":
    case "differs_from_original": {
      const f = String(p.field);
      for (const k of ["before", "after", "original", "now"]) {
        if (k in p || (i.params && k in i.params)) p[k] = fieldValue(t, f, i.params?.[k] ?? null);
      }
      p.field = fieldLabel(t, f);
      break;
    }
  }
  return t(`iss.${i.code}`, p);
}
