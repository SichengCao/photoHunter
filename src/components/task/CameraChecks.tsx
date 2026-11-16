"use client";
import { useI18n } from "@/lib/i18n";
import type { CameraCheck } from "@/modules/storyboard/checks";
import { CLOSE_M, FAR_M } from "@/modules/storyboard/checks";
import { compass } from "@/modules/storyboard/geo";

const NOTE: Record<CameraCheck["level"], string> = { ok: "ok", warn: "warn", bad: "bad", info: "" };
const r = (n: number) => Math.round(n);

/**
 * Shows the deterministic camera checks. Everything is labelled as an estimate; the only
 * action offered changes the facing, and only when the user clicks it.
 */
export function CameraChecks({
  checks,
  onFaceTarget,
}: {
  checks: CameraCheck[];
  onFaceTarget?: (deg: number) => void;
}) {
  const { t } = useI18n();
  if (checks.length === 0) return null;

  return (
    <div className="card" style={{ background: "var(--panel2)", gap: 8 }}>
      <div className="row spread">
        <h3>{t("check.title")}</h3>
        <span className="badge warn">{t("check.estimate")}</span>
      </div>
      <ul className="list-plain">
        {checks.map((c) => {
          let text: string;
          let fixDeg: number | null = null;
          switch (c.id) {
            case "heading":
              text =
                c.level === "bad"
                  ? t("check.heading.bad", {
                      heading: r(c.headingDeg),
                      hdir: compass(c.headingDeg),
                      bearing: r(c.bearingDeg),
                      bdir: compass(c.bearingDeg),
                      off: r(Math.abs(c.offDeg)),
                    })
                  : c.level === "warn"
                    ? t("check.heading.warn", { off: r(Math.abs(c.offDeg)), ultra: r(c.ultraHalfFov) })
                    : t("check.heading.ok", { off: r(Math.abs(c.offDeg)), main: r(c.mainHalfFov) });
              if (c.level !== "ok") fixDeg = r(c.bearingDeg) % 360;
              break;
            case "heading_unset":
              text = t("check.heading_unset", { bearing: r(c.bearingDeg), bdir: compass(c.bearingDeg) });
              fixDeg = r(c.bearingDeg) % 360;
              break;
            case "distance":
              text = [
                t("check.distance", { d: r(c.distanceM), ultra: r(c.ultraCoverageM), main: r(c.mainCoverageM) }),
                c.distanceM < CLOSE_M ? t("check.distance.close") : "",
                c.distanceM > FAR_M ? t("check.distance.far") : "",
              ]
                .filter(Boolean)
                .join(" ");
              break;
            case "target_unknown":
              text = t("check.target_unknown");
              break;
            case "near_place":
              text = t("check.near_place", { d: Math.max(1, r(c.distanceM)) });
              break;
          }
          return (
            <li key={c.id} className={`note ${NOTE[c.level]}`} style={{ display: "grid", gap: 6 }}>
              <span style={c.id === "near_place" ? { fontWeight: 600 } : undefined}>{text}</span>
              {fixDeg !== null && onFaceTarget && (
                <button
                  type="button"
                  className="btn sm"
                  style={{ justifySelf: "start" }}
                  onClick={() => onFaceTarget(fixDeg)}
                >
                  {t("check.fixHeading", { deg: fixDeg })}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="faint">{t("check.caveat")}</p>
    </div>
  );
}
