// Whole-video acceptance checks, derived from the Task Spec by code. The AI no longer writes
// these, so a buyer constraint can never be dropped to make room in a shot's checklist, and
// none is repeated in every shot. Unspecified values produce no check.
import type { AcceptanceCategory, TaskSpec } from "./spec";

export type DeliverableCheck =
  | { id: "orientation"; category: AcceptanceCategory; value: NonNullable<TaskSpec["deliverable"]["orientation"]> }
  | { id: "length"; category: AcceptanceCategory; seconds: number }
  | { id: "resolution"; category: AcceptanceCategory; value: string }
  | { id: "frameRate"; category: AcceptanceCategory; value: string }
  | { id: "colorProfile"; category: AcceptanceCategory; value: "standard" | "log" }
  | { id: "timeOfDay"; category: AcceptanceCategory; value: TaskSpec["timeOfDay"] }
  | { id: "playable"; category: AcceptanceCategory }
  | { id: "clean"; category: AcceptanceCategory };

export function deliverableChecks(spec: TaskSpec): DeliverableCheck[] {
  const d = spec.deliverable;
  const out: DeliverableCheck[] = [];
  if (d.orientation) out.push({ id: "orientation", category: "buyer_explicit", value: d.orientation });
  // ±0.5 s tolerance comes from the platform technical standard ("length").
  out.push({ id: "length", category: "technical_required", seconds: d.totalDurationSec });
  if (d.resolution !== "any") out.push({ id: "resolution", category: "buyer_explicit", value: d.resolution });
  if (d.frameRate !== "any") out.push({ id: "frameRate", category: "buyer_explicit", value: d.frameRate });
  if (d.colorProfile) out.push({ id: "colorProfile", category: "buyer_explicit", value: d.colorProfile });
  if (spec.timeOfDay !== "any") out.push({ id: "timeOfDay", category: "buyer_explicit", value: spec.timeOfDay });
  out.push({ id: "playable", category: "technical_required" }, { id: "clean", category: "technical_required" });
  return out;
}
