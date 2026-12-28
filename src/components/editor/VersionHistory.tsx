"use client";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { TaskSpec } from "@/modules/task/spec";
import type { VersionListItem } from "@/modules/task/versions";
import { DiffView } from "./DiffView";

interface Props {
  taskId: string;
  currentVersion: number;
  dirty: boolean;
  onRestored: () => void | Promise<void>;
}

/** Saved versions, a comparison between any two, and restore (as a new version). */
export function VersionHistory({ taskId, currentVersion, dirty, onRestored }: Props) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<VersionListItem[] | null>(null);
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState(currentVersion);
  const [specs, setSpecs] = useState<Record<number, TaskSpec>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || versions) return;
    api<{ versions: VersionListItem[] }>(`/api/tasks/${taskId}/versions`)
      .then((r) => {
        setVersions(r.versions);
        setFrom(r.versions.find((v) => v.version < currentVersion)?.version ?? null);
      })
      .catch((e) => setError(errorMessage(e, t)));
  }, [open, versions, taskId, currentVersion, t]);

  useEffect(() => {
    for (const v of [from, to]) {
      if (v === null || specs[v]) continue;
      api<{ spec: TaskSpec }>(`/api/tasks/${taskId}/versions/${v}`)
        .then((r) => setSpecs((s) => ({ ...s, [v]: r.spec })))
        .catch((e) => setError(errorMessage(e, t)));
    }
  }, [from, to, specs, taskId, t]);

  async function restore(version: number) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/tasks/${taskId}/versions/restore`, {
        method: "POST",
        json: { version, baseVersion: currentVersion },
      });
      await onRestored();
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  }

  const when = (iso: string) =>
    new Date(iso).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <details
      className="card"
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      data-testid="versions"
    >
      <summary>
        <h2 style={{ display: "inline" }}>{t("ver.title")}</h2>
      </summary>
      {error && <p className="note bad">{error}</p>}
      {!versions ? (
        <p className="faint">{t("ver.loading")}</p>
      ) : (
        <>
          <ul className="list-plain versions">
            {versions.map((v) => (
              <li key={v.version} className="row spread" data-version={v.version}>
                <span>
                  <b className="mono">v{v.version}</b> · {t(`ver.src.${v.source}`)}
                  {v.version === currentVersion && <span className="badge ok">{t("ver.current")}</span>}
                  <span className="faint"> · {when(v.createdAt)}</span>
                  {v.revision?.summary && <span className="faint"> · {v.revision.summary}</span>}
                  {v.revision?.instruction && <span className="faint"> · “{v.revision.instruction}”</span>}
                </span>
                {v.version !== currentVersion && (
                  <button
                    type="button"
                    className="btn sm"
                    disabled={dirty || busy}
                    title={dirty ? t("ver.restoreDirty") : t("ver.restoreHint")}
                    onClick={() => restore(v.version)}
                  >
                    {t("ver.restore")} v{v.version}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {dirty && <p className="faint">{t("ver.restoreDirty")}</p>}
          <p className="faint">{t("ver.restoreHint")}</p>
          {versions.length > 1 && (
            <div style={{ display: "grid", gap: 8 }}>
              <h3>{t("ver.compare")}</h3>
              <div className="row">
                <label className="field">
                  <span>{t("ver.from")}</span>
                  <select
                    className="input"
                    value={from ?? ""}
                    onChange={(e) => setFrom(Number(e.target.value))}
                    data-testid="compare-from"
                  >
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} · {t(`ver.src.${v.source}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>{t("ver.to")}</span>
                  <select
                    className="input"
                    value={to}
                    onChange={(e) => setTo(Number(e.target.value))}
                    data-testid="compare-to"
                  >
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} · {t(`ver.src.${v.source}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {from !== null && specs[from] && specs[to] ? (
                <DiffView before={specs[from]} after={specs[to]} />
              ) : (
                <p className="faint">{t("ver.loading")}</p>
              )}
            </div>
          )}
        </>
      )}
    </details>
  );
}
