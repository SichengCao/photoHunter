"use client";
import { useState } from "react";
import { CommitText, linesOf } from "@/components/editor/CommitText";
import { useI18n } from "@/lib/i18n";
import type { SpecEdit } from "@/modules/task/edits";
import { EQUIPMENT, ORIENTATIONS, TIMES_OF_DAY, type TaskSpec } from "@/modules/task/spec";

type Deliverable = TaskSpec["deliverable"];

/** The task requirements. With onEdit, the buyer can change them in the draft (no AI call). */
export function SpecSummary({ spec, onEdit }: { spec: TaskSpec; onEdit?: (e: SpecEdit) => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const d = spec.deliverable;
  const anyOr = (v: string, s = "") => (v === "any" ? t("any") : `${v}${s}`);
  const edit = editing && onEdit;
  const setD = (patch: Partial<Deliverable>) => onEdit?.({ kind: "setDeliverable", patch });

  return (
    <section className="card" data-testid="spec">
      <div className="row spread">
        <h2>{t("task.spec")}</h2>
        <div className="row">
          {onEdit && (
            <button type="button" className="btn sm" onClick={() => setEditing((e) => !e)} data-testid="edit-spec">
              {editing ? t("spec.done") : t("spec.edit")}
            </button>
          )}
          <span className="badge ai">{spec.provenance.generatedBy === "openai" ? "OpenAI" : "Claude"}</span>
        </div>
      </div>
      {edit ? (
        <CommitText
          multiline
          rows={2}
          value={spec.summary}
          label={t("field.summary")}
          onCommit={(value) => onEdit({ kind: "setField", field: "summary", value })}
        />
      ) : (
        <p>{spec.summary}</p>
      )}
      <dl className="kv">
        <dt>{t("task.duration")}</dt>
        <dd className="mono">
          {edit ? (
            <CommitText
              type="number"
              min={1}
              max={300}
              step={0.5}
              value={String(d.totalDurationSec)}
              label={t("task.duration")}
              testId="total-duration"
              onCommit={(v) => Number(v) > 0 && setD({ totalDurationSec: Number(v) })}
            />
          ) : (
            `${d.totalDurationSec} s`
          )}
        </dd>
        <dt>{t("task.orientation")}</dt>
        <dd>
          {edit ? (
            <select
              className="input"
              aria-label={t("task.orientation")}
              data-testid="orientation"
              value={d.orientation ?? ""}
              onChange={(e) =>
                setD({ orientation: e.target.value === "" ? null : (e.target.value as Deliverable["orientation"]) })
              }
            >
              <option value="">{t("unspecified")}</option>
              {ORIENTATIONS.map((o) => (
                <option key={o} value={o}>
                  {t(`orientation.${o}`)}
                </option>
              ))}
            </select>
          ) : d.orientation ? (
            t(`orientation.${d.orientation}`)
          ) : (
            t("unspecified")
          )}
        </dd>
        <dt>{t("task.resolution")}</dt>
        <dd>
          {edit ? (
            <select
              className="input"
              aria-label={t("task.resolution")}
              value={d.resolution}
              onChange={(e) => setD({ resolution: e.target.value as Deliverable["resolution"] })}
            >
              {(["any", "1080p", "4k"] as const).map((v) => (
                <option key={v} value={v}>
                  {anyOr(v)}
                </option>
              ))}
            </select>
          ) : (
            anyOr(d.resolution)
          )}
        </dd>
        <dt>{t("task.frameRate")}</dt>
        <dd>
          {edit ? (
            <select
              className="input"
              aria-label={t("task.frameRate")}
              value={d.frameRate}
              onChange={(e) => setD({ frameRate: e.target.value as Deliverable["frameRate"] })}
            >
              {(["any", "24", "25", "30", "60"] as const).map((v) => (
                <option key={v} value={v}>
                  {anyOr(v, " fps")}
                </option>
              ))}
            </select>
          ) : (
            anyOr(d.frameRate, " fps")
          )}
        </dd>
        <dt>{t("task.color")}</dt>
        <dd>
          {edit ? (
            <select
              className="input"
              aria-label={t("task.color")}
              value={d.colorProfile ?? ""}
              onChange={(e) =>
                setD({ colorProfile: e.target.value === "" ? null : (e.target.value as "standard" | "log") })
              }
            >
              <option value="">{t("unspecified")}</option>
              <option value="standard">{t("color.standard")}</option>
              <option value="log">{t("color.log")}</option>
            </select>
          ) : d.colorProfile ? (
            t(`color.${d.colorProfile}`)
          ) : (
            t("unspecified")
          )}
        </dd>
        <dt>{t("task.time")}</dt>
        <dd>
          {edit ? (
            <select
              className="input"
              aria-label={t("task.time")}
              value={spec.timeOfDay}
              onChange={(e) => onEdit({ kind: "setTimeOfDay", value: e.target.value as TaskSpec["timeOfDay"] })}
            >
              {TIMES_OF_DAY.map((v) => (
                <option key={v} value={v}>
                  {t(`time.${v}`)}
                </option>
              ))}
            </select>
          ) : (
            t(`time.${spec.timeOfDay}`)
          )}
        </dd>
        <dt>{t("task.equipment")}</dt>
        <dd>
          {edit ? (
            <select
              className="input"
              aria-label={t("task.equipment")}
              value={spec.equipment}
              onChange={(e) => onEdit({ kind: "setEquipment", value: e.target.value as TaskSpec["equipment"] })}
            >
              {EQUIPMENT.map((v) => (
                <option key={v} value={v}>
                  {t(`equipment.${v}`)}
                </option>
              ))}
            </select>
          ) : (
            t(`equipment.${spec.equipment}`)
          )}
        </dd>
        <dt>{t("task.difficulty")}</dt>
        <dd>
          <span className={`tier ${spec.difficulty}`}>{spec.difficulty}</span>{" "}
          <span className="muted">{spec.difficultyReason}</span>
        </dd>
      </dl>
      <div className="grid2">
        {(["subjects", "mustHave", "avoid"] as const).map((field) =>
          edit ? (
            <label key={field} className="field">
              <span>
                {t(`task.${field}`)} <span className="faint">· {t("sb.oneLine")}</span>
              </span>
              <CommitText
                multiline
                rows={3}
                value={spec[field].join("\n")}
                label={t(`task.${field}`)}
                onCommit={(v) => onEdit({ kind: "setList", field, items: linesOf(v) })}
              />
            </label>
          ) : (
            <List key={field} title={t(`task.${field}`)} items={spec[field]} />
          ),
        )}
      </div>
      {spec.sequence.length > 0 && (
        <div>
          <span className="eyebrow">{t("task.sequence")}</span>
          <ol>
            {spec.sequence.map((st, i) => (
              <li key={i}>
                {st.description}
                {st.movementType && <span className="faint"> · {t(`move.${st.movementType}`)}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {spec.ambiguities.length > 0 && (
        <div className="note warn">
          <strong>{t("task.questions")}</strong>
          <ul>
            {spec.ambiguities.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <span className="eyebrow">{title}</span>
      <ul>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}
