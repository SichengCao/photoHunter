"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { compass } from "@/modules/storyboard/geo";
import type { DirectionView } from "@/modules/task/direction";
import type { TaskRow } from "@/modules/task/repo";
import type { TaskSpec } from "@/modules/task/spec";
import { ShotCard } from "./ShotCard";

interface Props {
  task: TaskRow;
  spec: TaskSpec;
  hasLocation: boolean;
  direction: DirectionView | null;
  onPlanned: () => void | Promise<void>;
}

export function PlanSection({ task, spec, hasLocation, direction, onPlanned }: Props) {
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
      await api(`/api/tasks/${task.id}/plan`, { method: "POST" });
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
          <button type="button" className={`btn ${planned ? "" : "primary"}`} onClick={generate} disabled={busy}>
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
          {spec.shots.map((shot, i) => (
            <ShotCard
              key={shot.id}
              shot={shot}
              index={i}
              orientation={spec.deliverable.orientation}
              direction={direction}
              stage={shot.stage !== null ? (spec.sequence[shot.stage] ?? null) : null}
            />
          ))}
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
    <p className={`note ${d.status === "unresolved" ? "warn" : ""}`}>
      <strong>{t("dir.title")}:</strong> {text}
    </p>
  );
}
