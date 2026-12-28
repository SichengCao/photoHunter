"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n/dict";
import type { Proposal } from "@/modules/task/draft";
import type { TaskSpec } from "@/modules/task/spec";
import { DiffView } from "./DiffView";
import { IssueList } from "./IssueList";

interface Props {
  base: TaskSpec;
  baseVersion: number;
  proposal: Proposal;
  saving: boolean;
  onAccept: (acknowledged: string[]) => void;
  onDiscard: () => void;
}

/** Before/after review of an AI revision. Nothing is saved until the buyer accepts. */
export function ProposalReview({ base, baseVersion, proposal, saving, onAccept, onDiscard }: Props) {
  const { t } = useI18n();
  const [ack, setAck] = useState(false);
  const warnings = proposal.issues.filter((i) => i.severity === "warning");
  const errors = proposal.issues.filter((i) => i.severity === "error");
  const n = proposal.targetShotId ? base.shots.findIndex((s) => s.id === proposal.targetShotId) + 1 : 0;
  return (
    <section className="card proposal" data-testid="proposal">
      <h3>{proposal.source === "ai_shot" ? t("prop.title.ai_shot", { n }) : t("prop.title.ai_plan")}</h3>
      {proposal.instruction && <p className="faint">{t("prop.instruction", { text: proposal.instruction })}</p>}
      {proposal.summary && <p>{proposal.summary}</p>}
      {proposal.affectsSequence && (
        <p className="note warn">
          {t("prop.affects", {
            reasons: (proposal.sequenceReasons ?? []).map((r) => t(`prop.reason.${r}` as MessageKey)).join(", "),
          })}
        </p>
      )}
      <DiffView before={base} after={proposal.spec} />
      <IssueList issues={proposal.issues} spec={proposal.spec} compact />
      {warnings.length > 0 && (
        <label className="row">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> {t("ed.ackWarnings")}
        </label>
      )}
      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={saving || errors.length > 0 || (warnings.length > 0 && !ack)}
          onClick={() => onAccept(warnings.map((w) => w.id))}
        >
          {t("prop.accept", { v: baseVersion + 1 })}
        </button>
        <button type="button" className="btn ghost" onClick={onDiscard} disabled={saving}>
          {t("prop.discard")}
        </button>
      </div>
    </section>
  );
}
