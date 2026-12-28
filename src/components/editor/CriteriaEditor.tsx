"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { isProtected, type SpecEdit } from "@/modules/task/edits";
import { isMandatory, type Shot } from "@/modules/task/spec";
import { CommitText } from "./CommitText";

/**
 * Per-shot acceptance criteria. Buyer-owned criteria are editable; AI suggestions are optional
 * until the buyer makes them required; platform-standard criteria are shown locked.
 */
export function CriteriaEditor({ shot, onEdit }: { shot: Shot; onEdit: (e: SpecEdit) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    onEdit({ kind: "addCriterion", shotId: shot.id, text });
    setDraft("");
  };
  return (
    <div className="crit-ed" data-testid="criteria">
      <span className="eyebrow">{t("crit.title")}</span>
      <ul className="list-plain">
        {shot.acceptance.map((a, i) => {
          const locked = isProtected(a.category);
          const optional = a.category === "ai_recommended";
          return (
            <li key={`${i}:${a.text}`} className={`crit-row ${optional ? "optional" : ""}`} data-category={a.category}>
              <span
                className={`badge ${locked ? "real" : isMandatory(a.category) ? "warn" : "diag"}`}
                title={t(`acc.${a.category}.hint`)}
              >
                {locked ? "🔒 " : ""}
                {t(`acc.${a.category}`)}
              </span>
              <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                {locked ? (
                  <span>{a.text}</span>
                ) : (
                  <CommitText
                    value={a.text}
                    label={a.text}
                    onCommit={(text) =>
                      onEdit(
                        text.trim()
                          ? { kind: "updateCriterion", shotId: shot.id, index: i, text: text.trim() }
                          : { kind: "deleteCriterion", shotId: shot.id, index: i },
                      )
                    }
                  />
                )}
                <span className="faint" style={{ fontSize: 12 }}>
                  {locked ? t("crit.locked") : optional ? t("crit.optional") : t("crit.required")}
                </span>
              </div>
              {!locked && (
                <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                  {optional && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => onEdit({ kind: "confirmCriterion", shotId: shot.id, index: i })}
                    >
                      {t("crit.makeRequired")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn sm ghost"
                    aria-label={`${t("crit.remove")}: ${a.text}`}
                    onClick={() => onEdit({ kind: "deleteCriterion", shotId: shot.id, index: i })}
                  >
                    ✕
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className="input"
          style={{ flex: 1, minWidth: 180 }}
          value={draft}
          placeholder={t("crit.addPh")}
          aria-label={t("crit.add")}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="btn sm" disabled={!draft.trim()}>
          {t("crit.add")}
        </button>
      </form>
    </div>
  );
}
