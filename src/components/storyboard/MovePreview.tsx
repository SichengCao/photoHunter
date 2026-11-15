"use client";
import { useEffect, useRef, useState } from "react";
import { cropHeight, easeInOut, lerpCrop, moveCrops } from "@/modules/storyboard/frame";
import type { Orientation } from "@/modules/storyboard/geo";
import type { MovementParams } from "@/modules/task/spec";
import { SceneSketch } from "./SceneSketch";

interface Props {
  movement: MovementParams;
  orientation: Orientation;
  durationSec: number;
  label: string;
  playLabel: string;
  pauseLabel: string;
}

const HOLD_MS = 600; // pause on the last frame before looping

/** The camera's view moving from the start frame to the end frame (port of V2 runPlayer). */
export function MovePreview({ movement, orientation, durationSec, label, playLabel, pauseLabel }: Props) {
  const { start, end } = moveCrops(movement, orientation);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    // Autoplay unless the viewer prefers reduced motion.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depends on a browser-only media query
    if (!reduced) setPlaying(true);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const total = durationSec * 1000;
    let t0: number | null = null;
    const tick = (now: number) => {
      t0 ??= now;
      const elapsed = (now - t0) % (total + HOLD_MS);
      setT(Math.min(1, elapsed / total));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [playing, durationSec]);

  const c = lerpCrop(start, end, easeInOut(t));
  const h = cropHeight(c.w, orientation);

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <svg
        viewBox={`${c.x.toFixed(1)} ${c.y.toFixed(1)} ${c.w.toFixed(1)} ${h.toFixed(1)}`}
        role="img"
        aria-label={label}
        style={{
          aspectRatio: orientation === "vertical" ? "9 / 16" : orientation === "square" ? "1" : "16 / 9",
          maxHeight: 360,
        }}
      >
        <SceneSketch />
      </svg>
      <div className="row spread">
        <button type="button" className="btn sm" onClick={() => setPlaying((p) => !p)}>
          {playing ? pauseLabel : playLabel}
        </button>
        <span className="mono faint">
          {(t * durationSec).toFixed(1)}s / {durationSec.toFixed(1)}s
        </span>
      </div>
    </div>
  );
}
