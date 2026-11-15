// Framing math for storyboard diagrams, ported from the V2 prototype (applyMove, clampC,
// ease). Works on an abstract 1600×900 canvas; a crop is {x, y, w} and its height follows
// from the frame orientation.
import type { MovementParams } from "@/modules/task/spec";
import type { Orientation } from "./geo";

export const CANVAS = { w: 1600, h: 900 } as const;
/** The subject's position on the schematic canvas. */
export const SUBJECT = { x: 800, y: 470 } as const;

export interface Crop {
  x: number;
  y: number;
  w: number;
}

const ASPECT: Record<Orientation, number> = { vertical: 16 / 9, horizontal: 9 / 16, square: 1 };

export const cropHeight = (w: number, o: Orientation) => w * ASPECT[o];
const maxWidth = (o: Orientation) => Math.min(CANVAS.w, CANVAS.h / ASPECT[o]);
const MIN_W = 140;

export function clampCrop(c: Crop, o: Orientation): Crop {
  const w = Math.max(MIN_W, Math.min(c.w, maxWidth(o)));
  const h = cropHeight(w, o);
  return {
    x: Math.max(0, Math.min(c.x, CANVAS.w - w)),
    y: Math.max(0, Math.min(c.y, CANVAS.h - h)),
    w,
  };
}

export const cropCenter = (c: Crop, o: Orientation) => ({ x: c.x + c.w / 2, y: c.y + cropHeight(c.w, o) / 2 });

export const centeredCrop = (cx: number, cy: number, w: number, o: Orientation) =>
  clampCrop({ x: cx - w / 2, y: cy - cropHeight(w, o) / 2, w }, o);

/** Share of the widest possible frame each framing uses. */
const FRAMING_SCALE: Record<MovementParams["startFraming"], number> = {
  extreme_wide: 1,
  wide: 0.75,
  medium: 0.5,
  close: 0.3,
  detail: 0.18,
};

export function framingCrop(framing: MovementParams["startFraming"], o: Orientation): Crop {
  return centeredCrop(SUBJECT.x, SUBJECT.y, maxWidth(o) * FRAMING_SCALE[framing], o);
}

/** Start and end crops for a movement. */
export function moveCrops(m: MovementParams, o: Orientation): { start: Crop; end: Crop } {
  const s = framingCrop(m.startFraming, o);
  const h = cropHeight(s.w, o);
  const c = cropCenter(s, o);
  const endW = framingCrop(m.endFraming, o).w;
  let e: Crop;
  switch (m.type) {
    case "push":
      e = centeredCrop(SUBJECT.x, SUBJECT.y, Math.min(endW, s.w * 0.85), o);
      break;
    case "pull":
      e = centeredCrop(c.x, c.y, Math.max(endW, s.w * 1.2), o);
      break;
    case "pan":
      e = { x: s.x + (m.direction === "left" ? -1 : 1) * s.w * 0.95, y: s.y, w: s.w };
      break;
    case "tilt":
      e = { x: s.x, y: s.y + (m.direction === "up" ? -1 : 1) * h * 0.4, w: s.w };
      break;
    case "walk": {
      const dx = m.direction === "left" ? -0.55 : m.direction === "right" ? 0.55 : 0;
      const dw = m.direction === "forward" ? 0.8 : m.direction === "backward" ? 1.2 : 0.92;
      e = { x: s.x + s.w * dx, y: s.y + 10, w: s.w * dw };
      break;
    }
    case "orbit":
      e = { x: s.x + (m.direction === "counterclockwise" ? -1 : 1) * s.w * 0.45, y: s.y, w: s.w * 0.9 };
      break;
    default:
      e = { ...s };
  }
  return { start: s, end: clampCrop(e, o) };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const lerpCrop = (a: Crop, b: Crop, t: number): Crop => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  w: lerp(a.w, b.w, t),
});
