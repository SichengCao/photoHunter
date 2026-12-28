"use client";
import { useI18n } from "@/lib/i18n";
import type { TaskSpec } from "@/modules/task/spec";
import { suggestedEndFraming, type Issue } from "@/modules/task/validate";
import type { SpecEdit } from "@/modules/task/edits";
import { issueText } from "./format";

const ORDER = { error: 0, warning: 1, info: 2 } as const;

interface Props {
  issues: Issue[];
  spec: TaskSpec;
  onSelectShot?: (id: string) => void;
  onEdit?: (e: SpecEdit) => void;
  /** Only issues for this shot (plus none of the plan-level ones). */
  shotId?: string;
  compact?: boolean;
}

/** Errors, items needing confirmation and notes, each tied to its shot where it has one. */
export function IssueList({ issues, spec, onSelectShot, onEdit, shotId, compact }: Props) {
  const { t } = useI18n();
  const shown = (shotId ? issues.filter((i) => i.shotId === shotId) : issues).toSorted(
    (a, b) => ORDER[a.severity] - ORDER[b.severity],
  );
  if (shown.length === 0) return compact ? null : <p className="note ok">{t("iss.none")}</p>;
  const index = (id?: string) => spec.shots.findIndex((s) => s.id === id);
  return (
    <ul className="issues" data-testid={shotId ? `issues-${shotId}` : "issues"}>
      {shown.map((i) => {
        const n = index(i.shotId);
        const shot = n >= 0 ? spec.shots[n] : null;
        const fix =
          i.code === "framing_rule" && shot && onEdit
            ? suggestedEndFraming(shot.movement.type, shot.movement.startFraming)
            : null;
        return (
          <li key={i.id} className={`issue ${i.severity}`} data-code={i.code} data-severity={i.severity}>
            <span className={`badge ${i.severity === "error" ? "bad" : i.severity === "warning" ? "warn" : "diag"}`}>
              {t(`iss.${i.severity}`)}
            </span>
            <span>
              {shot && !shotId && (
                <button type="button" className="linkish" onClick={() => onSelectShot?.(shot.id)}>
                  {n + 1} · {shot.name}
                </button>
              )}{" "}
              {issueText(t, i)}
            </span>
            {fix && shot && (
              <button
                type="button"
                className="btn sm"
                onClick={() => onEdit?.({ kind: "updateMovement", shotId: shot.id, patch: { endFraming: fix } })}
              >
                {t("iss.fix", { f: t(`framing.${fix}`) })}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export const worstFor = (issues: Issue[], shotId: string) => {
  const mine = issues.filter((i) => i.shotId === shotId);
  return mine.some((i) => i.severity === "error")
    ? "error"
    : mine.some((i) => i.severity === "warning")
      ? "warning"
      : null;
};
