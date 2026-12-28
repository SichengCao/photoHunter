"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { diffSpecs } from "@/modules/task/diff";
import type { DraftState } from "@/modules/task/draft";
import type { Issue } from "@/modules/task/validate";
import { DiffView } from "./DiffView";
import { IssueList } from "./IssueList";

interface Props {
  draft: DraftState;
  issues: Issue[];
  saving: boolean;
  error: string | null;
  conflict: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDiscard: () => void;
  onSave: (acknowledged: string[]) => void;
  onReload: () => void;
}

/** Saved / unsaved state, undo and redo, and the review step before a new version is saved. */
export function EditBar({
  draft,
  issues,
  saving,
  error,
  conflict,
  onUndo,
  onRedo,
  onDiscard,
  onSave,
  onReload,
}: Props) {
  const { t } = useI18n();
  const [reviewing, setReviewing] = useState(false);
  const [ack, setAck] = useState(false);
  const changes = diffSpecs(draft.base.spec, draft.present).length;
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const dirty = changes > 0;

  return (
    <div className={`editbar card ${dirty ? "dirty" : ""}`} data-testid="editbar">
      <div className="row spread">
        <span data-testid="save-state" className={dirty ? "warn" : "faint"}>
          {dirty ? t("ed.unsaved", { n: changes }) : t("ed.saved", { v: draft.base.version })}
        </span>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" onClick={onUndo} disabled={!draft.past.length || !!draft.proposal}>
            ↶ {t("ed.undo")}
          </button>
          <button type="button" className="btn sm" onClick={onRedo} disabled={!draft.future.length || !!draft.proposal}>
            ↷ {t("ed.redo")}
          </button>
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => {
              setReviewing(false);
              onDiscard();
            }}
            disabled={!dirty}
          >
            {t("ed.discard")}
          </button>
          <button
            type="button"
            className="btn sm primary"
            onClick={() => {
              setAck(false);
              setReviewing(true);
            }}
            disabled={!dirty || reviewing}
          >
            {t("ed.review")}
          </button>
        </div>
      </div>
      {conflict && (
        <p className="note bad" role="alert">
          {t("ed.conflict")}{" "}
          <button type="button" className="btn sm" onClick={onReload}>
            {t("ed.reload")}
          </button>
        </p>
      )}
      {error && !conflict && (
        <p className="note bad" role="alert">
          {error}
        </p>
      )}
      {reviewing && dirty && (
        <div className="review" data-testid="save-review">
          <h3>{t("ed.changes")}</h3>
          <DiffView before={draft.base.spec} after={draft.present} />
          <IssueList issues={issues.filter((i) => i.severity !== "info")} spec={draft.present} compact />
          {errors.length > 0 && <p className="note bad">{t("ed.blocked", { n: errors.length })}</p>}
          {errors.length === 0 && warnings.length > 0 && (
            <label className="row">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="ack" />{" "}
              {t("ed.ackWarnings")}
            </label>
          )}
          <div className="row">
            <button
              type="button"
              className="btn primary"
              data-testid="save"
              disabled={saving || errors.length > 0 || (warnings.length > 0 && !ack)}
              onClick={() => onSave(warnings.map((w) => w.id))}
            >
              {saving ? t("ed.saving") : t("ed.save", { v: draft.base.version + 1 })}
            </button>
            <button type="button" className="btn ghost" onClick={() => setReviewing(false)}>
              {t("ed.cancel")}
            </button>
          </div>
        </div>
      )}
      <span className="faint" style={{ fontSize: 12 }}>
        {t("ed.noAi")}
      </span>
    </div>
  );
}
