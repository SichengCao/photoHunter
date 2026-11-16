// Deterministic camera-position checks, ported from the V2 prototype's consistency panel.
// Every result here is an estimate computed from map coordinates: the target point may be
// a building's centroid rather than its entrance, and nothing accounts for obstructions,
// building size or access. Nothing in this module moves the camera; it only reports.
import { angleDiff, bearingDeg, compass, distanceM, fovFor, type LatLng, type Orientation } from "./geo";

export type CheckLevel = "ok" | "warn" | "bad" | "info";

/** "estimate" = calculated from coordinates. Site-verified checks will come with on-site evidence (M4). */
export type CheckBasis = "estimate";

export type CameraCheck =
  | {
      id: "heading";
      level: CheckLevel;
      basis: CheckBasis;
      headingDeg: number;
      bearingDeg: number;
      offDeg: number;
      /** Half field of view of the widest (ultra) and the main lens for this orientation. */
      ultraHalfFov: number;
      mainHalfFov: number;
    }
  | { id: "heading_unset"; level: "info"; basis: CheckBasis; bearingDeg: number }
  | {
      id: "distance";
      level: CheckLevel;
      basis: CheckBasis;
      distanceM: number;
      ultraCoverageM: number;
      mainCoverageM: number;
    }
  | { id: "target_unknown"; level: "info"; basis: CheckBasis }
  /** The camera sits almost on the place's map point; direction and framing cannot be estimated. */
  | { id: "near_place"; level: "bad"; basis: CheckBasis; distanceM: number };

export interface CameraCheckInput {
  shoot: LatLng;
  headingDeg: number | null;
  /** The confirmed place's coordinates, when known (Google cache). */
  target: LatLng | null;
  orientation: Orientation;
}

/**
 * Closer than this to the place's map point, the buyer most likely placed the camera on the
 * place marker. We do not know the building outline, so we never say the camera is "inside".
 */
export const NEAR_PLACE_M = 5;
/** Closer than this, a large building may not fit even with the ultra-wide lens. */
export const CLOSE_M = 15;
/** Farther than this, the subject is likely too small without a long lens. */
export const FAR_M = 300;

const coverage = (d: number, fovDeg: number) => 2 * d * Math.tan(((fovDeg / 2) * Math.PI) / 180);

export function cameraChecks({ shoot, headingDeg, target, orientation }: CameraCheckInput): CameraCheck[] {
  if (!target) return [{ id: "target_unknown", level: "info", basis: "estimate" }];

  const d = distanceM(shoot, target);
  if (d < NEAR_PLACE_M) return [{ id: "near_place", level: "bad", basis: "estimate", distanceM: d }];
  const b = bearingDeg(shoot, target);
  const ultraFov = fovFor("ultra", orientation);
  const mainFov = fovFor("main", orientation);
  const checks: CameraCheck[] = [];

  if (headingDeg === null) {
    checks.push({ id: "heading_unset", level: "info", basis: "estimate", bearingDeg: b });
  } else {
    const off = angleDiff(headingDeg, b);
    const abs = Math.abs(off);
    checks.push({
      id: "heading",
      level: abs <= mainFov / 2 ? "ok" : abs <= ultraFov / 2 ? "warn" : "bad",
      basis: "estimate",
      headingDeg,
      bearingDeg: b,
      offDeg: off,
      ultraHalfFov: ultraFov / 2,
      mainHalfFov: mainFov / 2,
    });
  }

  checks.push({
    id: "distance",
    level: d < CLOSE_M || d > FAR_M ? "warn" : "info",
    basis: "estimate",
    distanceM: d,
    ultraCoverageM: coverage(d, ultraFov),
    mainCoverageM: coverage(d, mainFov),
  });

  return checks;
}

/** One-line plain-English summary for the planning prompt. */
export function checksForPrompt(checks: CameraCheck[]): string[] {
  return checks.flatMap((c): string[] => {
    switch (c.id) {
      case "heading":
        return [
          c.level === "bad"
            ? `CONFLICT (estimate): the buyer's camera facing is ${Math.round(c.headingDeg)}°, but the target is at ${Math.round(c.bearingDeg)}° (${compass(c.bearingDeg)}), ${Math.round(Math.abs(c.offDeg))}° away, outside even the ultra-wide field of view (±${Math.round(c.ultraHalfFov)}°).`
            : c.level === "warn"
              ? `Estimate: the target is ${Math.round(Math.abs(c.offDeg))}° off the buyer's camera facing; only the ultra-wide lens keeps it in frame.`
              : `Estimate: the target is within the buyer's camera facing (${Math.round(Math.abs(c.offDeg))}° off center).`,
        ];
      case "heading_unset":
        return [
          `The buyer did not set a camera facing; the target is at ${Math.round(c.bearingDeg)}° (${compass(c.bearingDeg)}).`,
        ];
      case "distance":
        return [
          `Estimate: about ${Math.round(c.distanceM)} m to the map point of the target; the ultra-wide frame covers about ${Math.round(c.ultraCoverageM)} m across at that distance, the main lens about ${Math.round(c.mainCoverageM)} m.` +
            (c.distanceM < CLOSE_M ? " This is close: a large building may not fit in frame." : "") +
            (c.distanceM > FAR_M ? " This is far: the subject may look small." : ""),
        ];
      case "target_unknown":
        return ["The target's coordinates are unknown, so direction and framing could not be estimated."];
      case "near_place":
        return [
          `UNCONFIRMED POSITION (estimate): the shooting position is only about ${Math.round(c.distanceM)} m from the place's map point, which may be the place marker rather than where the camera will stand. Direction and framing cannot be estimated. Do not assume a position; say in planNotes that the buyer must confirm the camera position before publishing.`,
        ];
    }
  });
}
