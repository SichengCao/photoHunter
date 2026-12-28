// The shooting direction is decided here, by code, from the buyer's heading and the
// estimated target bearing. The AI never sets it, and shot text carries no absolute
// direction, so there is exactly one actionable heading (or none, while unresolved).
import { cameraChecks, NEAR_PLACE_M } from "@/modules/storyboard/checks";
import { bearingDeg, distanceM, normalizeDeg, type LatLng, type Orientation } from "@/modules/storyboard/geo";
import type { GoogleCache, HeadingConflict, LocationRow, TaskRow } from "./repo";
import type { ShootingDirection, TaskSpec } from "./spec";

/** A major conflict: the target lies outside even the ultra-wide field of view. */
export function hasMajorHeadingConflict(
  shoot: LatLng,
  headingDeg: number | null,
  target: LatLng | null,
  orientation: Orientation,
): boolean {
  return cameraChecks({ shoot, headingDeg, target, orientation }).some((c) => c.id === "heading" && c.level === "bad");
}

export function isNearPlace(shoot: LatLng, target: LatLng | null): boolean {
  return target !== null && distanceM(shoot, target) < NEAR_PLACE_M;
}

/** Conflict state to store when the buyer confirms a location. */
export function conflictOnConfirm(major: boolean, acknowledged: boolean): HeadingConflict {
  if (!major) return "none";
  return acknowledged ? "acknowledged" : "unresolved";
}

export interface DirectionView {
  status: ShootingDirection["status"];
  buyerHeadingDeg: number | null;
  /** From map coordinates; null once the Google cache has expired. */
  estimatedTargetBearingDeg: number | null;
  /** The one heading shot instructions may use; null while unresolved or unknown. */
  actionableHeadingDeg: number | null;
  actionableSource: "buyer" | "target_estimate" | null;
}

export function shootingDirection(loc: LocationRow, cache: GoogleCache | null): DirectionView {
  // A bearing to a point a few meters away says nothing about where the subject is.
  const est =
    cache?.place && !loc.nearPlace
      ? Math.round(normalizeDeg(bearingDeg({ lat: loc.shootLat, lng: loc.shootLng }, cache.place))) % 360
      : null;
  const buyer = loc.shootHeadingDeg;
  const base = { buyerHeadingDeg: buyer, estimatedTargetBearingDeg: est };

  if (loc.headingConflict === "unresolved") {
    return { ...base, status: "unresolved", actionableHeadingDeg: null, actionableSource: null };
  }
  if (loc.headingConflict === "acknowledged") {
    return { ...base, status: "acknowledged", actionableHeadingDeg: buyer, actionableSource: "buyer" };
  }
  if (buyer !== null) return { ...base, status: "consistent", actionableHeadingDeg: buyer, actionableSource: "buyer" };
  if (est !== null)
    return { ...base, status: "consistent", actionableHeadingDeg: est, actionableSource: "target_estimate" };
  return { ...base, status: "unknown", actionableHeadingDeg: null, actionableSource: null };
}

export function directionSnapshot(d: DirectionView): ShootingDirection {
  return {
    buyerHeadingDeg: d.buyerHeadingDeg,
    estimatedTargetBearingDeg: d.estimatedTargetBearingDeg,
    status: d.status,
  };
}

/** Re-evaluate orientation-dependent checks from the current draft/saved spec. */
export function locationForSpec(loc: LocationRow | null, spec: TaskSpec | null): LocationRow | null {
  if (!loc || loc.headingConflict === "acknowledged" || !loc.googleCache?.place) return loc;
  return {
    ...loc,
    headingConflict: hasMajorHeadingConflict(
      { lat: loc.shootLat, lng: loc.shootLng },
      loc.shootHeadingDeg,
      loc.googleCache.place,
      spec?.deliverable.orientation ?? "vertical",
    )
      ? "unresolved"
      : "none",
  };
}

export type PublishBlocker =
  | "archived"
  | "plan_stale"
  | "safety_review"
  | "no_location"
  | "no_plan"
  | "heading_unresolved"
  | "position_near_place"
  | "orientation_unspecified";

/**
 * What must be resolved before the task can be published (M1 adds the publish step).
 * Drafts and preliminary plans are never blocked.
 */
export function publishBlockers(
  task: TaskRow,
  spec: TaskSpec | null,
  loc: LocationRow | null,
  planLocationRevision: number | null,
): PublishBlocker[] {
  const out: PublishBlocker[] = [];
  if (task.status === "archived") out.push("archived");
  if (task.safetyVerdict === "review") out.push("safety_review");
  if (loc && spec?.shots.length && planLocationRevision !== loc.revision) out.push("plan_stale");
  if (!loc) out.push("no_location");
  if (!spec || spec.shots.length === 0 || task.status !== "planned") out.push("no_plan");
  if (locationForSpec(loc, spec)?.headingConflict === "unresolved") out.push("heading_unresolved");
  if (loc?.nearPlace && !loc.nearPlaceConfirmedAt) out.push("position_near_place");
  // A creator cannot shoot without knowing the frame orientation; the buyer must choose it.
  if (spec && spec.deliverable.orientation === null) out.push("orientation_unspecified");
  return out;
}
