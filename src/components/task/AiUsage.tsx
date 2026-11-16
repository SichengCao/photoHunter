"use client";
import { useI18n } from "@/lib/i18n";
import type { AiCallSummary } from "@/modules/task/repo";

export function AiUsage({ calls }: { calls: AiCallSummary[] }) {
  const { t } = useI18n();
  if (calls.length === 0) return null;
  const cost = calls.reduce((s, c) => s + (c.estimatedCostUsd ?? 0), 0);
  const ms = calls.reduce((s, c) => s + c.latencyMs, 0);
  const usd = (n: number | null) => (n === null ? "—" : `$${n.toFixed(4)}`);
  const known = new Set(["screen_request", "interpret_request", "plan_shots"]);

  return (
    <section className="card">
      <h2>{t("ai.title")}</h2>
      <div style={{ overflowX: "auto" }}>
        <table className="data">
          <thead>
            <tr>
              <th>{t("ai.operation")}</th>
              <th>{t("ai.model")}</th>
              <th>{t("ai.status")}</th>
              <th>{t("ai.tokens")}</th>
              <th>{t("ai.cost")}</th>
              <th>{t("ai.latency")}</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((c, i) => (
              <tr key={i}>
                <td>{known.has(c.operation) ? t(`ai.op.${c.operation as "plan_shots"}`) : c.operation}</td>
                <td className="mono">{c.servedModel ?? c.model}</td>
                <td>{c.status}</td>
                <td className="mono">
                  {c.inputTokens === null ? "—" : c.inputTokens + (c.cacheReadTokens ?? 0)}
                  {c.cacheReadTokens ? (
                    <span className="faint"> ({t("ai.cached", { n: c.cacheReadTokens })})</span>
                  ) : null}
                  {" / "}
                  {c.outputTokens ?? "—"}
                  {c.reasoningTokens ? (
                    <span className="faint"> ({t("ai.reasoning", { n: c.reasoningTokens })})</span>
                  ) : null}
                </td>
                <td className="mono">{usd(c.estimatedCostUsd)}</td>
                <td className="mono">{(c.latencyMs / 1000).toFixed(1)}s</td>
              </tr>
            ))}
            <tr>
              <td colSpan={4}>
                <strong>{t("ai.total")}</strong>
              </td>
              <td className="mono">
                <strong>{usd(cost)}</strong>
              </td>
              <td className="mono">{(ms / 1000).toFixed(1)}s</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="faint">{t("ai.estimateNote")}</p>
    </section>
  );
}
