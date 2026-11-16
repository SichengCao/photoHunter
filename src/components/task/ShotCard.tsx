"use client";
import { useState } from "react";
import { FrameDiagram } from "@/components/storyboard/FrameDiagram";
import { MovePreview } from "@/components/storyboard/MovePreview";
import { useI18n } from "@/lib/i18n";
import { compass, type Orientation } from "@/modules/storyboard/geo";
import type { DirectionView } from "@/modules/task/direction";
import { isMandatory, type RequestedStage, type Shot } from "@/modules/task/spec";

interface Props {
  shot: Shot;
  index: number;
  orientation: Orientation;
  /** The single actionable direction for every shot, decided by code. */
  direction: DirectionView | null;
  stage: RequestedStage | null;
}

export function ShotCard({ shot, index, orientation, direction, stage }: Props) {
  const { t } = useI18n();
  const [view, setView] = useState<"diagram" | "preview">("diagram");
  const m = shot.movement;
  const moveLabel = [t(`move.${m.type}`), m.direction !== "none" ? t(`dir.${m.direction}`) : "", t(`speed.${m.speed}`)]
    .filter(Boolean)
    .join(" · ");
  const c = shot.camera;

  return (
    <article className="card" style={{ background: "var(--panel2)" }}>
      <div className="row spread">
        <h3>
          <span className="mono faint">{String(index + 1).padStart(2, "0")}</span> {shot.name}
        </h3>
        <span className="mono faint">
          {shot.durationSec}s · {t(`lens.${shot.lens}`)}
        </span>
      </div>
      {(stage || shot.continuesPrevious) && (
        <div className="row">
          {stage && shot.stage !== null && (
            <span className="badge diag">{t("plan.stage", { n: shot.stage + 1, desc: stage.description })}</span>
          )}
          {shot.continuesPrevious && <span className="faint">{t("plan.continues")}</span>}
        </div>
      )}
      <div className="shot">
        <div style={{ display: "grid", gap: 8, alignContent: "start" }}>
          <div className="seg" role="group" style={{ justifySelf: "start" }}>
            <button type="button" aria-pressed={view === "diagram"} onClick={() => setView("diagram")}>
              {t("plan.diagram")}
            </button>
            <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>
              {t("plan.preview")}
            </button>
          </div>
          <div className="diagram">
            {view === "diagram" ? (
              <FrameDiagram
                movement={m}
                orientation={orientation}
                label={`${shot.name}: ${moveLabel}`}
                startTag={t("plan.start")}
                endTag={t("plan.end")}
              />
            ) : (
              <MovePreview
                movement={m}
                orientation={orientation}
                durationSec={shot.durationSec}
                label={`${shot.name}: ${moveLabel}`}
                playLabel={t("plan.play")}
                pauseLabel={t("plan.pause")}
              />
            )}
            <span className="badge diag overlay-badge">DIAGRAM</span>
          </div>
          <span className="faint">
            {moveLabel} · {t(`framing.${m.startFraming}`)} → {t(`framing.${m.endFraming}`)}
          </span>
        </div>

        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <p>{shot.purpose}</p>

          <div className="note" style={{ display: "grid", gap: 4 }}>
            <span className="badge ai" style={{ justifySelf: "start" }}>
              {t("plan.aiCamera")}
            </span>
            <span>
              <strong>{t("plan.placement")}:</strong> {c.placementNote}
            </span>
            {direction && direction.status !== "unknown" && (
              <span>
                <strong>{t("plan.facing")}:</strong>{" "}
                {direction.actionableHeadingDeg === null ? (
                  <span className="badge warn">{t("dir.pending")}</span>
                ) : (
                  <>
                    {compass(direction.actionableHeadingDeg)} · {direction.actionableHeadingDeg}°{" "}
                    <span className="faint">
                      ({direction.actionableSource === "buyer" ? t("dir.fromBuyer") : t("dir.fromTarget")})
                    </span>
                  </>
                )}
              </span>
            )}
            {c.distanceToSubjectM !== null && (
              <span>
                <strong>{t("plan.distance")}:</strong> ~{Math.round(c.distanceToSubjectM)} m
              </span>
            )}
            {c.heightM !== null && (
              <span>
                <strong>{t("plan.height")}:</strong> ~{c.heightM} m
              </span>
            )}
          </div>

          <div>
            <span className="eyebrow">{t("plan.instructions")}</span>
            <ol>
              {shot.instructions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>

          <div>
            <span className="eyebrow">{t("plan.acceptance")}</span>
            <ul className="list-plain">
              {shot.acceptance.map((a) => (
                <li key={a.text} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                  <span
                    className={`badge ${isMandatory(a.category) ? "warn" : "diag"}`}
                    title={t(`acc.${a.category}.hint`)}
                  >
                    {t(`acc.${a.category}`)}
                  </span>
                  <span>{a.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </article>
  );
}
