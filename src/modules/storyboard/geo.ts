// Real-world camera geometry, ported from the V2 prototype's map-pixel version (camGeo)
// to latitude/longitude so it works on any confirmed location.
import type { LENSES } from "@/modules/task/spec";

export type Lens = (typeof LENSES)[number];
export type Orientation = "vertical" | "horizontal" | "square";

/** Diagrams need a frame shape; an unspecified orientation previews as horizontal (labelled). */
export const previewOrientation = (o: Orientation | null): Orientation => o ?? "horizontal";
/** Checks use the narrower vertical field of view when orientation is unspecified (conservative). */
export const checkOrientation = (o: Orientation | null): Orientation => o ?? "vertical";

/** Field of view in degrees by lens and frame orientation (smartphone equivalents, from V2). */
export const LENS_FOV: Record<Lens, { mm: number; vertical: number; horizontal: number }> = {
  ultra: { mm: 13, vertical: 81, horizontal: 108 },
  main: { mm: 26, vertical: 49, horizontal: 69 },
  tele: { mm: 77, vertical: 18, horizontal: 26 },
};

export function fovFor(lens: Lens, orientation: Orientation): number {
  const f = LENS_FOV[lens];
  return orientation === "vertical" ? f.vertical : f.horizontal;
}

const COMPASS = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
] as const;

export const normalizeDeg = (d: number) => ((d % 360) + 360) % 360;

export function compass(azimuthDeg: number): (typeof COMPASS)[number] {
  return COMPASS[Math.round(normalizeDeg(azimuthDeg) / 22.5) % 16];
}

export interface LatLng {
  lat: number;
  lng: number;
}

const R = 6_371_008.8; // mean Earth radius, meters
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance in meters. */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing from a to b, 0–360. */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return normalizeDeg(deg(Math.atan2(y, x)));
}

/** Signed smallest angle from `from` to `to`, in (-180, 180]. */
export function angleDiff(from: number, to: number): number {
  const d = normalizeDeg(to - from);
  return d > 180 ? d - 360 : d;
}

export interface CameraGeometry {
  distanceM: number;
  /** Bearing from camera to subject. */
  bearingToSubject: number;
  /** How far the subject is from the frame center, degrees (negative = left). */
  offCenterDeg: number;
  fovDeg: number;
  /** Width of the scene covered at the subject's distance, meters. */
  coverageM: number;
  subjectInFrame: boolean;
}

/** Where the subject sits in a camera's view. Heading is the compass direction the camera faces. */
export function cameraGeometry(
  camera: LatLng & { headingDeg: number },
  subject: LatLng,
  lens: Lens,
  orientation: Orientation,
): CameraGeometry {
  const d = distanceM(camera, subject);
  const b = bearingDeg(camera, subject);
  const fov = fovFor(lens, orientation);
  const off = angleDiff(camera.headingDeg, b);
  return {
    distanceM: d,
    bearingToSubject: b,
    offCenterDeg: off,
    fovDeg: fov,
    coverageM: 2 * d * Math.tan(rad(fov / 2)),
    subjectInFrame: Math.abs(off) <= fov / 2,
  };
}
