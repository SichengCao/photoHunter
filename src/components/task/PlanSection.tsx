"use client";
import { useState, type ReactNode } from "react";
import { usePaidRequest } from "@/lib/use-paid-request";
import { errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { compass } from "@/modules/storyboard/geo";
import type { DirectionView } from "@/modules/task/direction";
import type { TaskRow } from "@/modules/task/repo";
import type { TaskSpec } from "@/modules/task/spec";
import { deliverableChecks, type DeliverableCheck } from "@/modules/task/deliverable-checks";
import { isMandatory } from "@/modules/task/spec";
import { TECHNICAL_STANDARD, TECHNICAL_STANDARD_VERSION } from "@/modules/task/standards";

interface Props {
  task: TaskRow;
  spec: TaskSpec;
  hasLocation: boolean;
  direction: DirectionView | null;
  /** Unsaved edits: generating a plan would replace the version they are based on. */
  dirty: boolean;
  onPlanned: () => void | Promise<void>;
  /** The shot editor (rendered where the plan's shots go). */
  children?: ReactNode;
}

export function PlanSection({ task, spec, hasLocation, direction, dirty, onPlanned, children }: Props) {
  const paidApi = usePaidRequest();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const planned = spec.shots.length > 0;
  // A location change after planning leaves the old plan visible until it is regenerated.
  const canPlan = hasLocation && (task.status === "location_confirmed" || task.status === "planned");

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      await paidApi(`/api/tasks/${task.id}/plan`, { method: "POST", json: { baseVersion: task.currentSpecVersion } });
      await onPlanned();
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  }

  const total = spec.shots.reduce((s, x) => s + x.durationSec, 0);
  const target = spec.deliverable.totalDurationSec;
  const offBy = target > 0 ? Math.abs(total - target) / target : 0;

  return (
    <section className="card">
      <div className="row spread">
        <h2>{t("plan.title")}</h2>
        {canPlan && (
          <button
            type="button"
            className={`btn ${planned ? "" : "primary"}`}
            onClick={generate}
            disabled={busy || dirty}
            title={dirty ? t("ed.generateDirty") : undefined}
          >
            {busy && <span className="spinner" aria-hidden />}
            {planned ? t("plan.regenerate") : t("plan.generate")}
          </button>
        )}
      </div>
      {!hasLocation && <p className="faint">{t("plan.needLocation")}</p>}
      {busy && <p className="faint">{t("plan.working")}</p>}
      {error && (
        <p className="note bad" role="alert">
          {error}
        </p>
      )}

      {planned && (
        <>
          <p className={`note ${offBy > 0.15 ? "warn" : "ok"}`}>
            {t("plan.totalVsTarget", { total: Math.round(total * 10) / 10, target })}
          </p>
          {direction && <DirectionLine d={direction} />}
          {spec.deliverable.orientation === null && <p className="note warn">{t("plan.orientationPreview")}</p>}
          {children}
          <WholeVideoChecks checks={deliverableChecks(spec)} />
          <TechnicalStandard />
          {spec.planNotes.length > 0 && (
            <div>
              <span className="eyebrow">{t("plan.notes")}</span>
              <ul>
                {spec.planNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function DirectionLine({ d }: { d: DirectionView }) {
  const { t } = useI18n();
  const text =
    d.status === "unresolved"
      ? t("dir.unresolved", {
          buyer: d.buyerHeadingDeg ?? "—",
          est: d.estimatedTargetBearingDeg ?? "—",
          edir: d.estimatedTargetBearingDeg !== null ? compass(d.estimatedTargetBearingDeg) : "—",
        })
      : d.status === "acknowledged" && d.actionableHeadingDeg !== null
        ? t("dir.acknowledged", {
            deg: d.actionableHeadingDeg,
            dir: compass(d.actionableHeadingDeg),
            est: d.estimatedTargetBearingDeg ?? "—",
          })
        : d.actionableHeadingDeg !== null
          ? t(d.actionableSource === "buyer" ? "dir.consistent.buyer" : "dir.consistent.target", {
              deg: d.actionableHeadingDeg,
              dir: compass(d.actionableHeadingDeg),
            })
          : t("dir.unknown");
  return (
    <div className={`note ${d.status === "unresolved" ? "warn" : ""}`} style={{ display: "grid", gap: 4 }}>
      <span>
        <strong>{t("dir.title")}:</strong> {text}
      </span>
      {d.actionableHeadingDeg !== null && <span className="faint">{t("dir.startNote")}</span>}
    </div>
  );
}

/** The standard that "Platform standard" criteria refer to, disclosed next to the plan. */
function TechnicalStandard() {
  const { t, lang } = useI18n();
  return (
    <details className="note">
      <summary>{t("std.title", { v: TECHNICAL_STANDARD_VERSION })}</summary>
      <p className="faint" style={{ marginTop: 6 }}>
        {t("std.lead")}
      </p>
      <ul>
        {TECHNICAL_STANDARD.map((s) => (
          <li key={s.id}>{lang === "zh" ? s.zh : s.en}</li>
        ))}
      </ul>
    </details>
  );
}

/** Checks for the whole video, generated from the Task Spec (not written by the AI). */
function WholeVideoChecks({ checks }: { checks: DeliverableCheck[] }) {
  const { t } = useI18n();
  const text = (c: DeliverableCheck) => {
    switch (c.id) {
      case "orientation":
        return t("whole.orientation", { v: t(`orientation.${c.value}`) });
      case "length":
        return t("whole.length", { s: c.seconds });
      case "resolution":
        return t("whole.resolution", { v: c.value });
      case "frameRate":
        return t("whole.frameRate", { v: c.value });
      case "colorProfile":
        return t("whole.colorProfile", { v: t(`color.${c.value}`) });
      case "timeOfDay":
        return t("whole.timeOfDay", { v: t(`time.${c.value}`) });
      case "playable":
        return t("whole.playable");
      case "clean":
        return t("whole.clean");
    }
  };
  return (
    <div>
      <span className="eyebrow">{t("whole.title")}</span>
      <ul className="list-plain" style={{ marginTop: 6 }}>
        {checks.map((c) => (
          <li key={c.id} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
            <span className={`badge ${isMandatory(c.category) ? "warn" : "diag"}`}>{t(`acc.${c.category}`)}</span>
            <span>{text(c)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
