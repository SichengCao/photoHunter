import { CANVAS, SUBJECT } from "@/modules/storyboard/frame";

/**
 * A neutral schematic street scene on the 1600×900 storyboard canvas. It is a diagram, not
 * a picture of the real place, and is always shown with a DIAGRAM badge.
 */
export function SceneSketch() {
  const bx = SUBJECT.x - 210;
  const groundY = 650;
  return (
    <g aria-hidden>
      <rect x={0} y={0} width={CANVAS.w} height={CANVAS.h} fill="var(--scene-sky)" />
      <rect x={0} y={groundY} width={CANVAS.w} height={CANVAS.h - groundY} fill="var(--scene-ground)" />
      <rect x={0} y={740} width={CANVAS.w} height={110} fill="var(--scene-road)" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <rect key={i} x={40 + i * 200} y={792} width={90} height={6} fill="var(--scene-detail)" opacity={0.6} />
      ))}
      {/* neighbours */}
      <rect x={120} y={430} width={260} height={groundY - 430} fill="var(--scene-building)" opacity={0.55} />
      <rect x={1220} y={470} width={280} height={groundY - 470} fill="var(--scene-building)" opacity={0.55} />
      {/* subject building */}
      <rect x={bx} y={300} width={420} height={groundY - 300} fill="var(--scene-building)" />
      {[0, 1, 2].map((r) =>
        [0, 1, 2, 3].map((c) => (
          <rect
            key={`${r}-${c}`}
            x={bx + 34 + c * 92}
            y={336 + r * 82}
            width={56}
            height={48}
            rx={3}
            fill="var(--scene-detail)"
          />
        )),
      )}
      <rect x={SUBJECT.x - 40} y={560} width={80} height={groundY - 560} rx={4} fill="var(--scene-detail)" />
      {/* trees */}
      {[470, 1140].map((x) => (
        <g key={x}>
          <rect x={x - 5} y={590} width={10} height={60} fill="var(--scene-detail)" />
          <circle cx={x} cy={570} r={40} fill="var(--scene-detail)" opacity={0.8} />
        </g>
      ))}
      {/* subject marker */}
      <circle cx={SUBJECT.x} cy={SUBJECT.y} r={10} fill="none" stroke="var(--fg)" strokeWidth={3} opacity={0.8} />
      <circle cx={SUBJECT.x} cy={SUBJECT.y} r={3} fill="var(--fg)" opacity={0.8} />
    </g>
  );
}
