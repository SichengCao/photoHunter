"use client";
import { useId } from "react";
import { CANVAS, cropCenter, cropHeight, lerp, moveCrops } from "@/modules/storyboard/frame";
import type { Orientation } from "@/modules/storyboard/geo";
import type { MovementParams } from "@/modules/task/spec";
import { SceneSketch } from "./SceneSketch";

interface Props {
  movement: MovementParams;
  orientation: Orientation;
  label: string;
  startTag: string;
  endTag: string;
}

/** Start frame, end frame and motion arrows over the schematic scene (port of V2 frameSVG). */
export function FrameDiagram({ movement, orientation, label, startTag, endTag }: Props) {
  const uid = useId().replace(/:/g, "");
  const { start: s, end: e } = moveCrops(movement, orientation);
  const hs = cropHeight(s.w, orientation);
  const he = cropHeight(e.w, orientation);
  const moving = movement.type !== "static";

  // Fit the view to both frames with a margin.
  const minX = Math.min(s.x, e.x);
  const minY = Math.min(s.y, e.y);
  const maxX = Math.max(s.x + s.w, e.x + e.w);
  const maxY = Math.max(s.y + hs, e.y + he);
  const pad = Math.max(maxX - minX, maxY - minY) * 0.08;
  const vx = Math.max(0, minX - pad);
  const vy = Math.max(0, minY - pad);
  const vw = Math.min(CANVAS.w, maxX + pad) - vx;
  const vh = Math.min(CANVAS.h, maxY + pad) - vy;
  const sf = Math.max(vw, vh) / 420; // keeps strokes and labels a constant on-screen size

  const cs = cropCenter(s, orientation);
  const ce = cropCenter(e, orientation);
  const corners: [number, number, number, number][] = [
    [s.x, s.y, e.x, e.y],
    [s.x + s.w, s.y, e.x + e.w, e.y],
    [s.x, s.y + hs, e.x, e.y + he],
    [s.x + s.w, s.y + hs, e.x + e.w, e.y + he],
  ];

  return (
    <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} role="img" aria-label={label}>
      <SceneSketch />
      <defs>
        <mask id={`m${uid}`}>
          <rect x={0} y={0} width={CANVAS.w} height={CANVAS.h} fill="#fff" />
          <rect x={s.x} y={s.y} width={s.w} height={hs} fill="#000" />
          {moving && <rect x={e.x} y={e.y} width={e.w} height={he} fill="#000" />}
        </mask>
        <marker id={`a${uid}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0 0L10 5L0 10z" fill="var(--accent)" />
        </marker>
      </defs>
      <rect x={0} y={0} width={CANVAS.w} height={CANVAS.h} fill="#06080b" opacity={0.5} mask={`url(#m${uid})`} />

      <rect x={s.x} y={s.y} width={s.w} height={hs} fill="none" stroke="var(--path)" strokeWidth={2.4 * sf} />
      {[1, 2].map((k) => (
        <g key={k} stroke="#fff" strokeOpacity={0.28} strokeWidth={sf}>
          <line x1={s.x + (s.w * k) / 3} y1={s.y} x2={s.x + (s.w * k) / 3} y2={s.y + hs} />
          <line x1={s.x} y1={s.y + (hs * k) / 3} x2={s.x + s.w} y2={s.y + (hs * k) / 3} />
        </g>
      ))}
      <Tag x={s.x + 6 * sf} y={s.y + 6 * sf} text={startTag} color="var(--path)" sf={sf} />

      {moving && (
        <>
          <rect
            x={e.x}
            y={e.y}
            width={e.w}
            height={he}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2.4 * sf}
            strokeDasharray={`${10 * sf} ${6 * sf}`}
          />
          <Tag x={e.x + e.w - 6 * sf} y={e.y + he - 26 * sf} text={endTag} color="var(--accent)" sf={sf} alignRight />
        </>
      )}

      {movement.type === "push" || movement.type === "pull" ? (
        corners.map(([x1, y1, x2, y2], i) => {
          const [a, b, c, d] = movement.type === "pull" ? [x2, y2, x1, y1] : [x1, y1, x2, y2];
          return (
            <line
              key={i}
              x1={lerp(a, c, 0.12)}
              y1={lerp(b, d, 0.12)}
              x2={lerp(a, c, 0.88)}
              y2={lerp(b, d, 0.88)}
              stroke="var(--accent)"
              strokeWidth={2.2 * sf}
              markerEnd={`url(#a${uid})`}
            />
          );
        })
      ) : moving ? (
        <path
          d={`M${cs.x} ${cs.y} Q${(cs.x + ce.x) / 2} ${Math.min(cs.y, ce.y) - 40 * sf} ${ce.x} ${ce.y}`}
          stroke="var(--accent)"
          strokeWidth={2.6 * sf}
          fill="none"
          markerEnd={`url(#a${uid})`}
        />
      ) : (
        <circle cx={cs.x} cy={cs.y} r={7 * sf} fill="none" stroke="var(--accent)" strokeWidth={2 * sf} />
      )}
    </svg>
  );
}

function Tag({
  x,
  y,
  text,
  color,
  sf,
  alignRight,
}: {
  x: number;
  y: number;
  text: string;
  color: string;
  sf: number;
  alignRight?: boolean;
}) {
  const w = (text.length * 7.5 + 14) * sf;
  const left = alignRight ? x - w : x;
  return (
    <g>
      <rect x={left} y={y} width={w} height={20 * sf} rx={3 * sf} fill={color} />
      <text
        x={left + 7 * sf}
        y={y + 14 * sf}
        fontSize={11 * sf}
        fontFamily="IBM Plex Mono, ui-monospace, monospace"
        fontWeight={600}
        fill="#0b0e12"
      >
        {text}
      </text>
    </g>
  );
}
