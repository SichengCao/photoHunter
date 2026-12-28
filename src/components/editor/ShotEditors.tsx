"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { DIRECTIONS_FOR, type SpecEdit } from "@/modules/task/edits";
import {
  FRAMINGS,
  LENSES,
  MOVE_TYPES,
  SPEEDS,
  type MovementParams,
  type Shot,
  type TaskSpec,
} from "@/modules/task/spec";
import { CommitText, linesOf } from "./CommitText";
import { CriteriaEditor } from "./CriteriaEditor";
import { RegenPlaceholder } from "./RegenPlaceholder";

type Edit = (e: SpecEdit) => void;

/** Simple-mode moves: one click sets type and direction together (V2 presets). */
export const MOVE_PRESETS: { type: MovementParams["type"]; direction: MovementParams["direction"] }[] = [
  { type: "static", direction: "none" },
  { type: "push", direction: "forward" },
  { type: "pull", direction: "backward" },
  { type: "pan", direction: "left" },
  { type: "pan", direction: "right" },
  { type: "tilt", direction: "up" },
  { type: "tilt", direction: "down" },
  { type: "walk", direction: "forward" },
  { type: "orbit", direction: "clockwise" },
];

/** Committed when the slider is released, so dragging is one undo step. */
export function DurationInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const { t } = useI18n();
  return <Duration key={value} value={value} onCommit={onCommit} label={t("sb.duration")} />;
}

function Duration({ value, onCommit, label }: { value: number; onCommit: (v: number) => void; label: string }) {
  const [v, setV] = useState(value);
  const commit = () => v !== value && onCommit(v);
  return (
    <div className="range">
      <input
        type="range"
        min={1}
        max={Math.max(15, value)}
        step={0.5}
        value={v}
        aria-label={label}
        data-testid="duration"
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="mono">{v.toFixed(1)} s</span>
    </div>
  );
}

export function DurationStepper({ shot, onEdit }: { shot: Shot; onEdit: Edit }) {
  const { t } = useI18n();
  const set = (d: number) =>
    onEdit({ kind: "updateShot", shotId: shot.id, patch: { durationSec: Math.max(1, Math.min(60, d)) } });
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className="eyebrow">{t("sb.duration")}</span>
      <button
        type="button"
        className="btn sm"
        aria-label="−0.5 s"
        onClick={() => set(shot.durationSec - 0.5)}
        disabled={shot.durationSec <= 1}
      >
        −
      </button>
      <span className="mono" data-testid="duration-value">
        {shot.durationSec.toFixed(1)} s
      </span>
      <button type="button" className="btn sm" aria-label="+0.5 s" onClick={() => set(shot.durationSec + 0.5)}>
        +
      </button>
    </div>
  );
}

export function MovePresets({ shot, onEdit }: { shot: Shot; onEdit: Edit }) {
  const { t } = useI18n();
  const m = shot.movement;
  return (
    <div className="moves" role="group" aria-label={t("sb.move")}>
      {MOVE_PRESETS.map((p) => (
        <button
          key={`${p.type}-${p.direction}`}
          type="button"
          className="move"
          aria-pressed={m.type === p.type && m.direction === p.direction}
          onClick={() =>
            onEdit({ kind: "updateMovement", shotId: shot.id, patch: { type: p.type, direction: p.direction } })
          }
        >
          {t(`move.${p.type}`)} {p.direction !== "none" && t(`dir.${p.direction}`)}
        </button>
      ))}
    </div>
  );
}

function FramingSelect({ shot, which, onEdit }: { shot: Shot; which: "startFraming" | "endFraming"; onEdit: Edit }) {
  const { t } = useI18n();
  const label = `${t("sb.framing")} · ${t(which === "startFraming" ? "sb.start" : "sb.end")}`;
  return (
    <label className="field">
      <span>{t(which === "startFraming" ? "sb.start" : "sb.end")}</span>
      <select
        className="input"
        aria-label={label}
        value={shot.movement[which]}
        onChange={(e) => onEdit({ kind: "updateMovement", shotId: shot.id, patch: { [which]: e.target.value } })}
      >
        {FRAMINGS.map((f) => (
          <option key={f} value={f}>
            {t(`framing.${f}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FramingFields({ shot, onEdit }: { shot: Shot; onEdit: Edit }) {
  const { t } = useI18n();
  return (
    <div className="insp-sec">
      <span className="eyebrow">{t("sb.framing")}</span>
      <div className="grid2" style={{ gap: 8 }}>
        <FramingSelect shot={shot} which="startFraming" onEdit={onEdit} />
        <FramingSelect shot={shot} which="endFraming" onEdit={onEdit} />
      </div>
    </div>
  );
}

interface InspectorProps {
  spec: TaskSpec;
  shot: Shot;
  index: number;
  onEdit: Edit;
}

/** Advanced mode: every field of the selected shot (V2 inspector). */
export function ShotInspector({ spec, shot, index, onEdit }: InspectorProps) {
  const { t } = useI18n();
  const m = shot.movement;
  const id = shot.id;
  const move = (patch: Partial<MovementParams>) => onEdit({ kind: "updateMovement", shotId: id, patch });
  return (
    <aside
      className="card inspector"
      aria-label={t("sb.shotOf", { n: index + 1, total: spec.shots.length })}
      data-testid="inspector"
    >
      <span className="eyebrow">{t("sb.shotOf", { n: index + 1, total: spec.shots.length })}</span>
      <label className="field">
        <span>{t("sb.name")}</span>
        <CommitText
          value={shot.name}
          label={t("sb.name")}
          onCommit={(name) => onEdit({ kind: "updateShot", shotId: id, patch: { name } })}
        />
      </label>
      <label className="field">
        <span>{t("sb.purpose")}</span>
        <CommitText
          multiline
          rows={2}
          value={shot.purpose}
          label={t("sb.purpose")}
          onCommit={(purpose) => onEdit({ kind: "updateShot", shotId: id, patch: { purpose } })}
        />
      </label>

      <div className="insp-sec">
        <span className="eyebrow">{t("sb.move")}</span>
        <div className="seg" role="group" aria-label={t("sb.move")}>
          {MOVE_TYPES.map((k) => (
            <button key={k} type="button" aria-pressed={m.type === k} onClick={() => move({ type: k })}>
              {t(`move.${k}`)}
            </button>
          ))}
        </div>
        {m.type !== "static" && (
          <div className="seg" role="group" aria-label={t("sb.direction")}>
            {DIRECTIONS_FOR[m.type].map((d) => (
              <button key={d} type="button" aria-pressed={m.direction === d} onClick={() => move({ direction: d })}>
                {t(`dir.${d}`)}
              </button>
            ))}
          </div>
        )}
        <div className="seg" role="group" aria-label={t("sb.speed")}>
          {SPEEDS.map((s) => (
            <button key={s} type="button" aria-pressed={m.speed === s} onClick={() => move({ speed: s })}>
              {t(`speed.${s}`)}
            </button>
          ))}
        </div>
      </div>

      <FramingFields shot={shot} onEdit={onEdit} />

      <div className="insp-sec">
        <span className="eyebrow">{t("sb.duration")}</span>
        <DurationInput
          value={shot.durationSec}
          onCommit={(durationSec) => onEdit({ kind: "updateShot", shotId: id, patch: { durationSec } })}
        />
      </div>

      <div className="insp-sec">
        <span className="eyebrow">{t("sb.lens")}</span>
        <div className="seg" role="group" aria-label={t("sb.lens")}>
          {LENSES.map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={shot.lens === l}
              onClick={() => onEdit({ kind: "updateShot", shotId: id, patch: { lens: l } })}
            >
              {t(`lens.${l}`)}
            </button>
          ))}
        </div>
      </div>

      {spec.sequence.length > 0 && (
        <label className="field">
          <span>{t("sb.stage")}</span>
          <select
            className="input"
            value={shot.stage ?? ""}
            onChange={(e) =>
              onEdit({
                kind: "updateShot",
                shotId: id,
                patch: { stage: e.target.value === "" ? null : Number(e.target.value) },
              })
            }
          >
            <option value="">{t("sb.stageNone")}</option>
            {spec.sequence.map((s, i) => (
              <option key={i} value={i}>
                {i + 1}. {s.description}
              </option>
            ))}
          </select>
        </label>
      )}
      {index > 0 && (
        <label className="row">
          <input
            type="checkbox"
            checked={shot.continuesPrevious}
            onChange={(e) => onEdit({ kind: "updateShot", shotId: id, patch: { continuesPrevious: e.target.checked } })}
          />
          {t("sb.continues")}
        </label>
      )}

      <label className="field">
        <span>{t("sb.placement")}</span>
        <CommitText
          value={shot.camera.placementNote}
          label={t("sb.placement")}
          onCommit={(placementNote) => onEdit({ kind: "setPlacement", shotId: id, placementNote })}
        />
      </label>
      <label className="field">
        <span>
          {t("sb.subjects")} <span className="faint">· {t("sb.oneLine")}</span>
        </span>
        <CommitText
          multiline
          rows={2}
          value={shot.subjects.join("\n")}
          label={t("sb.subjects")}
          onCommit={(v) => onEdit({ kind: "updateShot", shotId: id, patch: { subjects: linesOf(v) } })}
        />
      </label>
      <label className="field">
        <span>
          {t("sb.instructions")} <span className="faint">· {t("sb.oneLine")}</span>
        </span>
        <CommitText
          multiline
          rows={4}
          value={shot.instructions.join("\n")}
          label={t("sb.instructions")}
          testId="instructions"
          onCommit={(v) => onEdit({ kind: "updateShot", shotId: id, patch: { instructions: linesOf(v) } })}
        />
      </label>

      <ShotActions spec={spec} shot={shot} index={index} onEdit={onEdit} />
      <CriteriaEditor shot={shot} onEdit={onEdit} />
      <RegenPlaceholder scope="shot" shotNumber={index + 1} />
    </aside>
  );
}

export function ShotActions({ spec, shot, index, onEdit }: InspectorProps) {
  const { t } = useI18n();
  return (
    <div className="row" style={{ gap: 6 }}>
      <button
        type="button"
        className="btn sm ghost"
        disabled={index === 0}
        onClick={() => onEdit({ kind: "moveShot", shotId: shot.id, toIndex: index - 1 })}
      >
        {t("sb.earlier")}
      </button>
      <button
        type="button"
        className="btn sm ghost"
        disabled={index === spec.shots.length - 1}
        onClick={() => onEdit({ kind: "moveShot", shotId: shot.id, toIndex: index + 1 })}
      >
        {t("sb.later")}
      </button>
      <button type="button" className="btn sm ghost" onClick={() => onEdit({ kind: "duplicateShot", shotId: shot.id })}>
        {t("sb.duplicate")}
      </button>
      <button
        type="button"
        className="btn sm ghost danger"
        disabled={spec.shots.length < 2}
        onClick={() => onEdit({ kind: "deleteShot", shotId: shot.id })}
      >
        {t("sb.delete")}
      </button>
    </div>
  );
}
