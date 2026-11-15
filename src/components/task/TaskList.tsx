"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { TaskRow } from "@/modules/task/repo";

export function TaskList() {
  const { t, lang } = useI18n();
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ tasks: TaskRow[] }>("/api/tasks")
      .then((b) => setTasks(b.tasks))
      .catch((e) => setError(errorMessage(e, t)));
  }, [t]);

  return (
    <div className="wrap narrow">
      <div className="row spread">
        <h1 style={{ fontSize: 30 }}>{t("nav.tasks")}</h1>
        <Link href="/new" className="btn primary">
          {t("nav.new")}
        </Link>
      </div>
      {error && <p className="note bad">{error}</p>}
      {!tasks && !error && <p className="faint">{t("task.loading")}</p>}
      {tasks?.length === 0 && <p className="faint">{t("task.empty")}</p>}
      {tasks?.map((task) => (
        <Link
          key={task.id}
          href={`/tasks/${task.id}`}
          className="card"
          style={{ textDecoration: "none", color: "inherit" }}
        >
          <div className="row spread">
            <h3>{task.title}</h3>
            <div className="row">
              {task.difficulty && <span className={`tier ${task.difficulty}`}>{task.difficulty}</span>}
              <span className="badge diag">{t(`task.status.${task.status}`)}</span>
            </div>
          </div>
          <p className="faint">
            {t("task.created", { date: new Date(task.createdAt).toLocaleString(lang === "zh" ? "zh-CN" : "en-US") })}
          </p>
        </Link>
      ))}
    </div>
  );
}
