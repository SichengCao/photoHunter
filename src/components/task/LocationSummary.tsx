"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { cameraChecks } from "@/modules/storyboard/checks";
import { compass, type Orientation } from "@/modules/storyboard/geo";
import { CameraChecks } from "./CameraChecks";
import type { DirectionView } from "@/modules/task/direction";
import type { TaskDetail } from "@/modules/task/service";

const PlaceMapLazy = dynamic(() => import("./PlaceMap").then((m) => m.PlaceMap), { ssr: false });

type Loc = NonNullable<TaskDetail["location"]>;

export function LocationSummary({
  taskId,
  location: l,
  orientation,
  direction,
  onChange,
  onResolved,
}: {
  taskId: string;
  location: Loc;
  orientation: Orientation;
  direction: DirectionView | null;
  onChange: () => void;
  onResolved: () => void | Promise<void>;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only an explicit click resolves the conflict; nothing changes on its own.
  async function resolve(action: "face_target" | "acknowledge" | "confirm_position") {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/tasks/${taskId}/location/resolve`, { method: "POST", json: { action } });
      await onResolved();
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  }
  const place = l.googleCache?.place ?? null;
  const sv = l.googleCache?.streetView ?? null;
  const shoot = { lat: l.shootLat, lng: l.shootLng };
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US");

  return (
    <section className="card" data-testid="location-summary" data-orientation={orientation}>
      <div className="row spread">
        <h2>{t("loc.title")}</h2>
        <button type="button" className="btn sm" onClick={onChange}>
          {t("loc.change")}
        </button>
      </div>
      <dl className="kv">
        <dt>{t("loc.label")}</dt>
        <dd>{l.label}</dd>
        <dt>{t("loc.shootPos")}</dt>
        <dd className="mono">
          {l.shootLat.toFixed(6)}, {l.shootLng.toFixed(6)}
        </dd>
        <dt>{t("loc.heading")}</dt>
        <dd>
          {l.shootHeadingDeg === null
            ? t("loc.headingNone")
            : `${compass(l.shootHeadingDeg)} · ${Math.round(l.shootHeadingDeg)}°`}
        </dd>
        {l.userNotes && (
          <>
            <dt>{t("loc.notes")}</dt>
            <dd>{l.userNotes}</dd>
          </>
        )}
      </dl>

      {/* Google Maps Content, kept apart from the user's own data. */}
      {place && (
        <div className="note" style={{ display: "grid", gap: 4 }}>
          <span>
            <strong>{t("loc.target")}:</strong> {place.displayName} ·{" "}
            <span className="faint">{place.formattedAddress}</span>
          </span>
          <span>
            <strong>{t("loc.streetView")}:</strong>{" "}
            {sv?.status === "available"
              ? t("loc.sv.available", { date: sv.date ? ` · ${sv.date}` : "" })
              : sv?.status === "none"
                ? t("loc.sv.none")
                : t("loc.sv.unknown")}
          </span>
          {l.googleCachedUntil && (
            <span className="faint">{t("loc.googleCacheUntil", { date: fmt(l.googleCachedUntil) })}</span>
          )}
          <span className="attribution">Google Maps</span>
        </div>
      )}
      {!place && l.googlePlaceId && <p className="note">{t("loc.googleExpired")}</p>}

      <CameraChecks checks={cameraChecks({ shoot, headingDeg: l.shootHeadingDeg, target: place, orientation })} />

      {l.nearPlace && !l.nearPlaceConfirmedAt && (
        <div className="row">
          <button type="button" className="btn sm primary" disabled={busy} onClick={onChange}>
            {t("loc.moveCamera")}
          </button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => resolve("confirm_position")}>
            {t("loc.confirmPosition")}
          </button>
        </div>
      )}

      {direction?.status === "unresolved" && (
        <div className="note warn" style={{ display: "grid", gap: 8 }}>
          <span>
            {t("dir.unresolved", {
              buyer: direction.buyerHeadingDeg ?? "—",
              est: direction.estimatedTargetBearingDeg ?? "—",
              edir: direction.estimatedTargetBearingDeg !== null ? compass(direction.estimatedTargetBearingDeg) : "—",
            })}
          </span>
          <div className="row">
            {direction.estimatedTargetBearingDeg !== null && (
              <button type="button" className="btn sm primary" disabled={busy} onClick={() => resolve("face_target")}>
                {t("dir.faceTarget", { deg: direction.estimatedTargetBearingDeg })}
              </button>
            )}
            <button type="button" className="btn sm" disabled={busy} onClick={() => resolve("acknowledge")}>
              {t("dir.acknowledge", { deg: direction.buyerHeadingDeg ?? "—" })}
            </button>
          </div>
          {error && <span className="faint">{error}</span>}
        </div>
      )}

      <PlaceMapLazy center={shoot} target={place} shoot={shoot} height={260} />
    </section>
  );
}
