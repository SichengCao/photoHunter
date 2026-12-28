"use client";
import { useState } from "react";
import { FrameDiagram } from "@/components/storyboard/FrameDiagram";
import { MovePreview } from "@/components/storyboard/MovePreview";
import { useI18n } from "@/lib/i18n";
import { compass, type Orientation } from "@/modules/storyboard/geo";
import type { DirectionView } from "@/modules/task/direction";
import type { Shot } from "@/modules/task/spec";
import { moveLabel, moveSummary } from "./format";

/** Diagram and animated preview of one shot, both drawn from its structured movement. */
export function ShotPreview({
  shot,
  orientation,
  compact,
}: {
  shot: Shot;
  orientation: Orientation;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<"diagram" | "preview">("diagram");
  const label = `${shot.name}: ${moveLabel(t, shot.movement)}`;
  return (
    <div
      style={{ display: "grid", gap: 8, alignContent: "start" }}
      data-testid="shot-preview"
      data-orientation={orientation}
    >
      <div className="seg" role="group" style={{ justifySelf: "start" }}>
        <button type="button" aria-pressed={view === "diagram"} onClick={() => setView("diagram")}>
          {t("plan.diagram")}
        </button>
        <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>
          {t("plan.preview")}
        </button>
      </div>
      <div className={`diagram ${compact ? "compact" : ""}`}>
        {view === "diagram" ? (
          <FrameDiagram
            movement={shot.movement}
            orientation={orientation}
            label={label}
            startTag={t("plan.start")}
            endTag={t("plan.end")}
          />
        ) : (
          <MovePreview
            movement={shot.movement}
            orientation={orientation}
            durationSec={shot.durationSec}
            label={label}
            playLabel={t("plan.play")}
            pauseLabel={t("plan.pause")}
          />
        )}
        <span className="badge diag overlay-badge">DIAGRAM</span>
      </div>
      <span className="faint" data-testid="move-summary">
        {moveSummary(t, shot.movement)} · {shot.durationSec} s
      </span>
      <span className="faint" style={{ fontSize: 12 }}>
        {t("sb.approx")}
      </span>
    </div>
  );
}

/** What the creator reads for a shot, rendered from the same structured data. */
export function CreatorReads({ shot, direction }: { shot: Shot; direction: DirectionView | null }) {
  const { t } = useI18n();
  const c = shot.camera;
  return (
    <div className="instr" data-testid="creator-reads">
      <span className="eyebrow" style={{ display: "block", marginBottom: 4 }}>
        {t("sb.creatorReads")}
      </span>
      <p>
        <strong>{moveSummary(t, shot.movement)}</strong> · {shot.durationSec} s · {t(`lens.${shot.lens}`)}
      </p>
      <p>{shot.purpose}</p>
      <p>
        <strong>{t("plan.placement")}:</strong> {c.placementNote}
      </p>
      {direction && direction.status !== "unknown" && (
        <p>
          <strong>{t("plan.facing")}:</strong>{" "}
          {direction.actionableHeadingDeg === null ? (
            <span className="badge warn">{t("dir.pending")}</span>
          ) : (
            <>
              {compass(direction.actionableHeadingDeg)} · {direction.actionableHeadingDeg}°{" "}
              <span className="faint">({t("dir.startNote")})</span>
            </>
          )}
        </p>
      )}
      <ol>
        {shot.instructions.map((s, i) => (
          <li key={`${i}:${s}`}>{s}</li>
        ))}
      </ol>
    </div>
  );
}
