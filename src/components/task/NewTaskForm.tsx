"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { usePaidRequest } from "@/lib/use-paid-request";
import { errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { TEMPLATES } from "@/lib/i18n/dict";
import { REQUEST_MAX, REQUEST_MIN } from "@/modules/task/inputs";
import type { CreatedTask } from "@/modules/task/service";

export function NewTaskForm() {
  const paidApi = usePaidRequest();
  const { t, lang } = useI18n();
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await paidApi<CreatedTask>("/api/tasks", { method: "POST", json: { requestText: text } });
      router.push(`/tasks/${created.taskId}`);
    } catch (err) {
      setError(errorMessage(err, t));
      setBusy(false);
    }
  }

  const len = text.trim().length;
  const tpl = TEMPLATES[lang];

  return (
    <div className="wrap narrow">
      <form className="card" onSubmit={submit}>
        <h1 style={{ fontSize: 30 }}>{t("new.title")}</h1>
        <p className="muted">{t("new.lead")}</p>
        <div className="row">
          <span className="eyebrow">{t("new.templates")}</span>
          <div className="chips">
            {(Object.keys(tpl) as (keyof typeof tpl)[]).map((k) => (
              <button key={k} type="button" className="chip" onClick={() => setText(tpl[k])} disabled={busy}>
                {t(`new.tpl.${k}`)}
              </button>
            ))}
          </div>
        </div>
        <textarea
          className="input"
          aria-label={t("new.title")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={REQUEST_MAX}
          rows={6}
          disabled={busy}
        />
        <div className="row spread">
          <span className="mono faint">{t("new.chars", { n: len, max: REQUEST_MAX })}</span>
          <button className="btn primary" disabled={busy || len < REQUEST_MIN}>
            {busy && <span className="spinner" aria-hidden />}
            {busy ? t("new.working") : t("new.submit")}
          </button>
        </div>
        {error && (
          <p className="note bad" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
