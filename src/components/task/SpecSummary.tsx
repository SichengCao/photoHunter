"use client";
import { useI18n } from "@/lib/i18n";
import type { TaskSpec } from "@/modules/task/spec";

export function SpecSummary({ spec }: { spec: TaskSpec }) {
  const { t } = useI18n();
  const d = spec.deliverable;
  const anyOr = (v: string, s = "") => (v === "any" ? t("any") : `${v}${s}`);

  return (
    <section className="card">
      <div className="row spread">
        <h2>{t("task.spec")}</h2>
        <span className="badge ai">{spec.provenance.generatedBy === "openai" ? "OpenAI" : "Claude"}</span>
      </div>
      <p>{spec.summary}</p>
      <dl className="kv">
        <dt>{t("task.duration")}</dt>
        <dd className="mono">{d.totalDurationSec} s</dd>
        <dt>{t("task.orientation")}</dt>
        <dd>{d.orientation ? t(`orientation.${d.orientation}`) : t("unspecified")}</dd>
        <dt>{t("task.resolution")}</dt>
        <dd>{anyOr(d.resolution)}</dd>
        <dt>{t("task.frameRate")}</dt>
        <dd>{anyOr(d.frameRate, " fps")}</dd>
        <dt>{t("task.color")}</dt>
        <dd>{d.colorProfile ? t(`color.${d.colorProfile}`) : t("unspecified")}</dd>
        <dt>{t("task.time")}</dt>
        <dd>{t(`time.${spec.timeOfDay}`)}</dd>
        <dt>{t("task.equipment")}</dt>
        <dd>{t(`equipment.${spec.equipment}`)}</dd>
        <dt>{t("task.difficulty")}</dt>
        <dd>
          <span className={`tier ${spec.difficulty}`}>{spec.difficulty}</span>{" "}
          <span className="muted">{spec.difficultyReason}</span>
        </dd>
      </dl>
      <div className="grid2">
        <List title={t("task.subjects")} items={spec.subjects} />
        <List title={t("task.mustHave")} items={spec.mustHave} />
        <List title={t("task.avoid")} items={spec.avoid} />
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
