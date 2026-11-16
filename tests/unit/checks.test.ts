import { describe, expect, it } from "vitest";
import { cameraChecks, checksForPrompt, type CameraCheck } from "@/modules/storyboard/checks";

// The buyer's real Lucky Apartments run (2026-11-15): camera ~11 m north of the place's map
// point, facing north, i.e. away from the building.
const LUCKY = { lat: 43.0729455, lng: -89.398334 };
const SHOOT = { lat: 43.073041, lng: -89.398318 };

const byId = <K extends CameraCheck["id"]>(cs: CameraCheck[], id: K) =>
  cs.find((c) => c.id === id) as Extract<CameraCheck, { id: K }>;

describe("camera checks", () => {
  it("flags the Lucky run: facing away from the place, and very close", () => {
    const cs = cameraChecks({ shoot: SHOOT, headingDeg: 0, target: LUCKY, orientation: "vertical" });
    const h = byId(cs, "heading");
    expect(h.level).toBe("bad");
    expect(Math.round(h.bearingDeg)).toBe(187);
    expect(Math.abs(h.offDeg)).toBeGreaterThan(170);
    const d = byId(cs, "distance");
    expect(d.level).toBe("warn");
    expect(d.distanceM).toBeGreaterThan(9);
    expect(d.distanceM).toBeLessThan(13);
    // 81° vertical-frame ultra-wide at ~11 m covers roughly 18–20 m.
    expect(d.ultraCoverageM).toBeGreaterThan(15);
    expect(d.ultraCoverageM).toBeLessThan(23);
  });

  it("labels every result as an estimate and never proposes a new position", () => {
    const cs = cameraChecks({ shoot: SHOOT, headingDeg: 0, target: LUCKY, orientation: "vertical" });
    for (const c of cs) {
      expect(c.basis).toBe("estimate");
      expect(Object.keys(c)).not.toEqual(expect.arrayContaining(["lat"]));
      expect(Object.keys(c)).not.toEqual(expect.arrayContaining(["suggestedPosition"]));
    }
  });

  it("passes when the camera faces the place, and grades a partial miss as warn", () => {
    const facing = cameraChecks({ shoot: SHOOT, headingDeg: 187, target: LUCKY, orientation: "vertical" });
    expect(byId(facing, "heading").level).toBe("ok");
    // Vertical frame: main ±24.5°, ultra ±40.5°.
    const partial = cameraChecks({ shoot: SHOOT, headingDeg: 187 + 35, target: LUCKY, orientation: "vertical" });
    expect(byId(partial, "heading").level).toBe("warn");
  });

  it("reports an unset heading and an unknown target as information only", () => {
    const unset = cameraChecks({ shoot: SHOOT, headingDeg: null, target: LUCKY, orientation: "horizontal" });
    expect(byId(unset, "heading_unset").level).toBe("info");
    expect(cameraChecks({ shoot: SHOOT, headingDeg: 0, target: null, orientation: "vertical" })).toEqual([
      { id: "target_unknown", level: "info", basis: "estimate" },
    ]);
  });

  it("does not warn about distance at an ordinary range", () => {
    const across = cameraChecks({
      shoot: { lat: 43.0734, lng: -89.39833 },
      headingDeg: 180,
      target: LUCKY,
      orientation: "vertical",
    });
    expect(byId(across, "distance").level).toBe("info");
    expect(byId(across, "heading").level).toBe("ok");
  });

  it("tells the planner about the conflict as an estimate, without prescribing a new spot", () => {
    const lines = checksForPrompt(
      cameraChecks({ shoot: SHOOT, headingDeg: 0, target: LUCKY, orientation: "vertical" }),
    );
    expect(lines.join("\n")).toMatch(/CONFLICT \(estimate\)/);
    expect(lines.join("\n")).toMatch(/close/);
    expect(lines.join("\n")).not.toMatch(/move to|relocate/i);
  });

  it("warns prominently when the camera sits on the place marker, without claiming it is inside", () => {
    // The 2026-11-16 UI test: shooting position ~2 m from the place point.
    const cs = cameraChecks({
      shoot: { lat: 43.072966, lng: -89.398339 },
      headingDeg: null,
      target: LUCKY,
      orientation: "vertical",
    });
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ id: "near_place", level: "bad", basis: "estimate" });
    const prompt = checksForPrompt(cs).join("\n");
    expect(prompt).toMatch(/UNCONFIRMED POSITION \(estimate\)/);
    expect(prompt).not.toMatch(/inside/i);
  });
});
