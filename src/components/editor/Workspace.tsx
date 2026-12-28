"use client";
import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { previewOrientation } from "@/modules/storyboard/geo";
import {
  acceptProposalRequest,
  draftReducer,
  initDraft,
  isDirty,
  saveEditsRequest,
  type DraftAction,
  type DraftState,
  type SaveRequest,
} from "@/modules/task/draft";
import type { SpecEdit } from "@/modules/task/edits";
import type { TaskDetail } from "@/modules/task/service";
import type { TaskSpec } from "@/modules/task/spec";
import { validateSpec } from "@/modules/task/validate";
import { PlanSection } from "../task/PlanSection";
import { SpecSummary } from "../task/SpecSummary";
import { EditBar } from "./EditBar";
import { IssueList } from "./IssueList";
import { AdvancedMode, SimpleMode } from "./Modes";
import { ProposalReview } from "./ProposalReview";
import { VersionHistory } from "./VersionHistory";

type Mode = "simple" | "advanced";
const MODE_KEY = "ls-sbmode";

function savedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "advanced" ? "advanced" : "simple";
  } catch {
    return "simple";
  }
}

interface Props {
  detail: TaskDetail & { spec: TaskSpec };
  /** The location picker or summary, rendered between the requirements and the plan. */
  location: ReactNode;
  onReload: () => void | Promise<void>;
}

/**
 * The editable workspace for one saved version. Simple and Advanced modes, the requirements,
 * the timeline, previews, instructions and checks all render from one draft (draft.present).
 * Remounted (keyed by version) after every save, so a new version starts a clean draft.
 */
export function Workspace({ detail, location, onReload }: Props) {
  const { t } = useI18n();
  const { task } = detail;
  const [draft, setDraft] = useState<DraftState>(() => initDraft(task.currentSpecVersion ?? 1, detail.spec));
  const [mode, setModeState] = useState<Mode>(savedMode);
  const [sel, setSel] = useState<string | null>(detail.spec.shots[0]?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const spec = draft.present;
  const issues = useMemo(() => validateSpec(spec, { base: draft.base.spec }), [spec, draft.base.spec]);
  const dirty = isDirty(draft);
  const orientation = previewOrientation(spec.deliverable.orientation);
  const index = Math.max(
    0,
    spec.shots.findIndex((s) => s.id === sel),
  );
  const shot = spec.shots[index] ?? null;

  function act(a: DraftAction) {
    try {
      const next = draftReducer(draft, a);
      // Select a shot the action just created (add, duplicate) so the buyer sees it.
      const before = new Set(draft.present.shots.map((s) => s.id));
      const created = next.present.shots.find((s) => !before.has(s.id));
      setDraft(next);
      if (created) setSel(created.id);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const edit = (e: SpecEdit) => act({ type: "edit", edit: e });

  const onUndoKey = useEffectEvent((redo: boolean) => act({ type: redo ? "redo" : "undo" }));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        onUndoKey(e.shiftKey);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function setMode(m: Mode) {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // storage unavailable: the choice lasts for this page only
    }
  }

  async function save(req: SaveRequest) {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/tasks/${task.id}/versions`, { method: "POST", json: req });
      await onReload();
    } catch (e) {
      const reason = e instanceof ApiClientError ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      if (reason === "version_conflict") setConflict(true);
      else setError(errorMessage(e, t));
    } finally {
      setSaving(false);
    }
  }

  const modeProps = shot && {
    spec,
    shot,
    index,
    orientation,
    direction: detail.direction,
    issues,
    onSelect: setSel,
    onEdit: edit,
    onAdvanced: () => setMode("advanced"),
  };

  return (
    <>
      <EditBar
        draft={draft}
        issues={issues}
        saving={saving}
        error={error}
        conflict={conflict}
        onUndo={() => act({ type: "undo" })}
        onRedo={() => act({ type: "redo" })}
        onDiscard={() => act({ type: "discardAll" })}
        onSave={(ack) => save(saveEditsRequest(draft, ack))}
        onReload={onReload}
      />

      <SpecSummary spec={spec} onEdit={draft.proposal ? undefined : edit} />

      {location}

      <PlanSection
        task={task}
        spec={spec}
        hasLocation={Boolean(detail.location)}
        direction={detail.direction}
        dirty={dirty}
        onPlanned={onReload}
      >
        {draft.proposal && (
          <ProposalReview
            base={draft.base.spec}
            baseVersion={draft.base.version}
            proposal={draft.proposal}
            saving={saving}
            onAccept={(ack) => save(acceptProposalRequest(draft, ack))}
            onDiscard={() => act({ type: "discardProposal" })}
          />
        )}
        {modeProps && !draft.proposal && (
          <>
            <div className="row spread">
              <div className="seg big" role="group" aria-label={t("ed.mode.label")}>
                <button type="button" aria-pressed={mode === "simple"} onClick={() => setMode("simple")}>
                  {t("ed.mode.simple")}
                </button>
                <button type="button" aria-pressed={mode === "advanced"} onClick={() => setMode("advanced")}>
                  ⚙ {t("ed.mode.advanced")}
                </button>
              </div>
            </div>
            <div>
              <span className="eyebrow">{t("iss.title")}</span>
              <IssueList issues={issues} spec={spec} onSelectShot={setSel} onEdit={edit} />
            </div>
            {mode === "simple" ? <SimpleMode {...modeProps} /> : <AdvancedMode {...modeProps} />}
          </>
        )}
      </PlanSection>

      <VersionHistory taskId={task.id} currentVersion={draft.base.version} dirty={dirty} onRestored={onReload} />
    </>
  );
}
