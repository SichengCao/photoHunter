"use client";
import { useI18n } from "@/lib/i18n";

/**
 * Where AI revisions will be requested (M1d): one shot, or the whole plan. Shown now so the
 * layout is final; disabled until the proposal endpoints exist. Proposals are reviewed with
 * ProposalReview before anything is saved.
 */
export function RegenPlaceholder({ scope, shotNumber }: { scope: "shot" | "plan"; shotNumber?: number }) {
  const { t } = useI18n();
  const title = scope === "shot" ? t("ai.regenShot", { n: shotNumber ?? 1 }) : t("ai.askPlan");
  return (
    <form className="askbar" onSubmit={(e) => e.preventDefault()} data-testid={`regen-${scope}`}>
      <span className="ai-badge">✦ {title}</span>
      <input
        className="input"
        disabled
        placeholder={scope === "shot" ? t("ai.regenShotPh") : t("ai.askPlanPh")}
        aria-label={title}
      />
      <button className="btn sm" disabled>
        {title}
      </button>
      <span className="faint" style={{ flexBasis: "100%", fontSize: 12 }}>
        {t("ai.soon")}
      </span>
    </form>
  );
}
