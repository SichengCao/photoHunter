"use client";
import { FrameDiagram } from "@/components/storyboard/FrameDiagram";
import { useI18n } from "@/lib/i18n";
import type { Orientation } from "@/modules/storyboard/geo";
import type { DirectionView } from "@/modules/task/direction";
import type { SpecEdit } from "@/modules/task/edits";
import type { Shot, TaskSpec } from "@/modules/task/spec";
import type { Issue } from "@/modules/task/validate";
import { CriteriaEditor } from "./CriteriaEditor";
import { moveLabel } from "./format";
import { IssueList, worstFor } from "./IssueList";
import { RegenPlaceholder } from "./RegenPlaceholder";
import { DurationStepper, FramingFields, MovePresets, ShotActions, ShotInspector } from "./ShotEditors";
import { CreatorReads, ShotPreview } from "./ShotPreview";

export interface ModeProps {
  spec: TaskSpec;
  shot: Shot;
  index: number;
  orientation: Orientation;
  direction: DirectionView | null;
  issues: Issue[];
  onSelect: (id: string) => void;
  onEdit: (e: SpecEdit) => void;
  onAdvanced?: () => void;
}

const total = (spec: TaskSpec) => Math.round(spec.shots.reduce((a, s) => a + s.durationSec, 0) * 10) / 10;

function Dot({ issues, id }: { issues: Issue[]; id: string }) {
  const w = worstFor(issues, id);
  return w ? (
    <span className={`dot ${w === "error" ? "bad" : "warn"}`} data-testid={`dot-${id}`} aria-label={w} />
  ) : null;
}

/** V2 Simple mode: sequence strip, quick controls, and the selected shot's references. */
export function SimpleMode(p: ModeProps) {
  const { t } = useI18n();
  const { spec, shot, index, orientation, issues, onSelect, onEdit } = p;
  const tot = total(spec);
  return (
    <div data-testid="mode-simple" style={{ display: "grid", gap: 14 }}>
      <section className="card" aria-label={t("sb.sequence", { s: tot })} style={{ padding: 0 }}>
        <div className="row spread" style={{ padding: "14px 14px 0" }}>
          <span className="eyebrow" data-testid="sequence-total">
            {t("sb.sequence", { s: tot })} · {t("sb.total", { total: tot, target: spec.deliverable.totalDurationSec })}
          </span>
        </div>
        <div className="seqstrip" data-testid="sequence">
          {spec.shots.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={`seqcard ${orientation === "vertical" ? "" : "h"}`}
              aria-pressed={s.id === shot.id}
              data-shot={s.id}
              onClick={() => onSelect(s.id)}
            >
              <span className="seqthumb">
                <FrameDiagram movement={s.movement} orientation={orientation} label={s.name} startTag="" endTag="" />
              </span>
              <span>
                <b>
                  {i + 1} · {s.name} <Dot issues={issues} id={s.id} />
                </b>
                <br />
                <small>
                  {moveLabel(t, s.movement)} · {s.durationSec.toFixed(1)}s
                </small>
              </span>
            </button>
          ))}
          <button type="button" className="seqadd" onClick={() => onEdit({ kind: "addShot", afterShotId: null })}>
            {t("sb.addShot")}
          </button>
        </div>
        <div className="durbar" aria-hidden>
          {spec.shots.map((s) => (
            <i key={s.id} className={s.id === shot.id ? "on" : ""} style={{ flex: s.durationSec }} />
          ))}
        </div>
      </section>

      <RegenPlaceholder scope="plan" />

      <section className="card shotdetail" aria-label={t("sb.shotOf", { n: index + 1, total: spec.shots.length })}>
        <div className="row spread">
          <div>
            <span className="eyebrow">{t("sb.shotOf", { n: index + 1, total: spec.shots.length })}</span>
            <h3 style={{ fontSize: 18 }}>{shot.name}</h3>
          </div>
          <button type="button" className="btn sm ghost" onClick={p.onAdvanced}>
            {t("sb.fineTune")}
          </button>
        </div>
        <IssueList issues={issues} spec={spec} shotId={shot.id} onEdit={onEdit} compact />
        <div className="shot">
          <ShotPreview shot={shot} orientation={orientation} />
          <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
            <MovePresets shot={shot} onEdit={onEdit} />
            <FramingFields shot={shot} onEdit={onEdit} />
            <DurationStepper shot={shot} onEdit={onEdit} />
            <CreatorReads shot={shot} direction={p.direction} />
          </div>
        </div>
        <ShotActions spec={spec} shot={shot} index={index} onEdit={onEdit} />
        <CriteriaEditor shot={shot} onEdit={onEdit} />
        <RegenPlaceholder scope="shot" shotNumber={index + 1} />
      </section>
    </div>
  );
}

/** V2 Advanced mode: timeline with a ruler, stage with the preview, full inspector. */
export function AdvancedMode(p: ModeProps) {
  const { t } = useI18n();
  const { spec, shot, index, orientation, issues, onSelect, onEdit } = p;
  const tot = total(spec);
  const ticks = Array.from({ length: Math.floor(tot) + 1 }, (_, s) => s);
  return (
    <div data-testid="mode-advanced" style={{ display: "grid", gap: 14 }}>
      <section className="card timeline" aria-label={t("sb.timeline")}>
        <div className="row spread" style={{ marginBottom: 8 }}>
          <span className="eyebrow">{t("sb.timeline")}</span>
          <span className="mono faint" data-testid="timeline-total">
            {t("sb.total", { total: tot, target: spec.deliverable.totalDurationSec })}
          </span>
        </div>
        <div className="track" data-testid="timeline">
          {spec.shots.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className="clip"
              aria-pressed={s.id === shot.id}
              data-shot={s.id}
              style={{ flexGrow: s.durationSec, flexBasis: 0 }}
              onClick={() => onSelect(s.id)}
            >
              <span style={{ minWidth: 0 }}>
                <b>
                  {i + 1} · {s.name} <Dot issues={issues} id={s.id} />
                </b>
                <small>
                  {moveLabel(t, s.movement)} · {s.durationSec.toFixed(1)}s
                </small>
              </span>
            </button>
          ))}
          <button type="button" className="addclip" onClick={() => onEdit({ kind: "addShot", afterShotId: shot.id })}>
            {t("sb.addShot")}
          </button>
        </div>
        <div className="ruler" aria-hidden>
          {tot > 0 &&
            ticks.map((s) => (
              <span key={s} style={{ left: `${(s / tot) * 100}%` }}>
                {s}s
              </span>
            ))}
        </div>
      </section>

      <div className="studio">
        <section className="card stage" aria-label={shot.name}>
          <IssueList issues={issues} spec={spec} shotId={shot.id} onEdit={onEdit} compact />
          <ShotPreview shot={shot} orientation={orientation} />
          <CreatorReads shot={shot} direction={p.direction} />
        </section>
        <ShotInspector spec={spec} shot={shot} index={index} onEdit={onEdit} />
      </div>
      <RegenPlaceholder scope="plan" />
    </div>
  );
}
