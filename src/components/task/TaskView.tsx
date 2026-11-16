"use client";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { TaskDetail } from "@/modules/task/service";
import { AiUsage } from "./AiUsage";
import { LocationPicker } from "./LocationPicker";
import { LocationSummary } from "./LocationSummary";
import { PlanSection } from "./PlanSection";
import { SpecSummary } from "./SpecSummary";

export function TaskView({ id }: { id: string }) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingLocation, setEditingLocation] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await api<TaskDetail>(`/api/tasks/${id}`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e, t));
    }
  }, [id, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
  }, [load]);

  if (error)
    return (
      <div className="wrap narrow">
        <p className="note bad">{error}</p>
      </div>
    );
  if (!detail)
    return (
      <div className="wrap narrow">
        <p className="faint">{t("task.loading")}</p>
      </div>
    );

  const { task, spec, location } = detail;
  const showPicker = !location || editingLocation;

  return (
    <div className="wrap">
      <header className="row spread">
        <div style={{ display: "grid", gap: 6 }}>
          <span className="eyebrow">
            {t(`task.status.${task.status}`)}
            {task.currentSpecVersion ? ` · ${t("task.specVersion", { n: task.currentSpecVersion })}` : ""}
          </span>
          <h1 style={{ fontSize: 30 }}>{task.title}</h1>
        </div>
        {task.difficulty && <span className={`tier ${task.difficulty}`}>{task.difficulty}</span>}
      </header>

      {task.safetyVerdict === "review" && (
        <p className="note warn">{t("task.review", { reason: task.safetyReason ?? "" })}</p>
      )}

      <section className="card">
        <span className="eyebrow">{t("task.request")}</span>
        <p style={{ whiteSpace: "pre-wrap" }}>{task.requestText}</p>
      </section>

      {spec && <SpecSummary spec={spec} />}

      {showPicker ? (
        <LocationPicker
          taskId={task.id}
          initialQuery={spec?.locationQuery ?? ""}
          initialLabel={location?.label ?? spec?.locationQuery ?? ""}
          orientation={spec?.deliverable.orientation ?? "vertical"}
          onConfirmed={async () => {
            setEditingLocation(false);
            await load();
          }}
          onCancel={location ? () => setEditingLocation(false) : undefined}
        />
      ) : (
        <LocationSummary
          taskId={task.id}
          location={location}
          direction={detail.direction}
          onResolved={load}
          orientation={spec?.deliverable.orientation ?? "vertical"}
          onChange={() => setEditingLocation(true)}
        />
      )}

      {spec && (
        <PlanSection
          task={task}
          spec={spec}
          hasLocation={Boolean(location)}
          direction={detail.direction}
          onPlanned={load}
        />
      )}

      {detail.publishBlockers.length > 0 && (
        <section className="card">
          <h2>{t("ready.title")}</h2>
          <ul>
            {detail.publishBlockers.map((b) => (
              <li key={b}>{t(`ready.${b}`)}</li>
            ))}
          </ul>
          <p className="faint">{t("ready.draftOk")}</p>
        </section>
      )}

      <AiUsage calls={detail.aiCalls} />

      {spec && (
        <details className="card">
          <summary>{t("raw.json")}</summary>
          <pre className="json">{JSON.stringify(spec, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
