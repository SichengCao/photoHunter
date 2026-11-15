import { describe, expect, it } from "vitest";
import { CANVAS, cropHeight, moveCrops } from "@/modules/storyboard/frame";
import { angleDiff, bearingDeg, cameraGeometry, compass, distanceM } from "@/modules/storyboard/geo";
import type { MovementParams } from "@/modules/task/spec";

describe("geo", () => {
  it("measures distance and bearing", () => {
    const a = { lat: 34.0522, lng: -118.2437 };
    const north = { lat: 34.0622, lng: -118.2437 };
    expect(distanceM(a, north)).toBeCloseTo(1112, -1);
    expect(bearingDeg(a, north)).toBeCloseTo(0, 3);
    expect(bearingDeg(north, a)).toBeCloseTo(180, 3);
  });

  it("names compass points and signed angles", () => {
    expect(compass(0)).toBe("N");
    expect(compass(208)).toBe("SSW");
    expect(compass(359)).toBe("N");
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(10, 350)).toBe(-20);
  });

  it("decides whether the subject is in frame (V2 consistency check)", () => {
    const subject = { lat: 34.0522, lng: -118.2437 };
    const camera = { lat: 34.05184, lng: -118.2437, headingDeg: 0 }; // ~40 m south, facing north
    const g = cameraGeometry(camera, subject, "ultra", "vertical");
    expect(g.subjectInFrame).toBe(true);
    expect(g.distanceM).toBeCloseTo(40, 0);
    expect(g.coverageM).toBeGreaterThan(60); // 81° FOV at 40 m

    const tele = cameraGeometry({ ...camera, headingDeg: 30 }, subject, "tele", "vertical");
    expect(tele.subjectInFrame).toBe(false); // 30° off with an 18° lens
  });
});

describe("framing", () => {
  const m = (p: Partial<MovementParams>): MovementParams => ({
    type: "static",
    direction: "none",
    speed: "slow",
    startFraming: "wide",
    endFraming: "wide",
    ...p,
  });

  it("push narrows the frame, pull widens it", () => {
    const push = moveCrops(m({ type: "push", direction: "forward", endFraming: "medium" }), "vertical");
    expect(push.end.w).toBeLessThan(push.start.w);
    const pull = moveCrops(
      m({ type: "pull", direction: "backward", startFraming: "medium", endFraming: "wide" }),
      "horizontal",
    );
    expect(pull.end.w).toBeGreaterThan(pull.start.w);
  });

  it("pans and tilts in the requested direction", () => {
    const left = moveCrops(m({ type: "pan", direction: "left", startFraming: "medium" }), "horizontal");
    expect(left.end.x).toBeLessThan(left.start.x);
    const right = moveCrops(m({ type: "pan", direction: "right", startFraming: "medium" }), "horizontal");
    expect(right.end.x).toBeGreaterThan(right.start.x);
    const up = moveCrops(m({ type: "tilt", direction: "up", startFraming: "close" }), "horizontal");
    expect(up.end.y).toBeLessThan(up.start.y);
  });

  it("keeps every frame inside the canvas", () => {
    for (const o of ["vertical", "horizontal", "square"] as const) {
      const { start, end } = moveCrops(m({ type: "pan", direction: "right", startFraming: "extreme_wide" }), o);
      for (const c of [start, end]) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.x + c.w).toBeLessThanOrEqual(CANVAS.w + 1e-9);
        expect(c.y + cropHeight(c.w, o)).toBeLessThanOrEqual(CANVAS.h + 1e-9);
      }
    }
  });
});
