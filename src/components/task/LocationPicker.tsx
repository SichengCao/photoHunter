"use client";
import dynamic from "next/dynamic";
import { useState, type FormEvent } from "react";
import { usePaidRequest } from "@/lib/use-paid-request";
import { ApiClientError, api, errorMessage } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { publicEnv } from "@/lib/public-env";
import type { PlaceCandidate, SearchOutcome } from "@/modules/location/google";
import { cameraChecks } from "@/modules/storyboard/checks";
import { compass, type LatLng, type Orientation } from "@/modules/storyboard/geo";
import { CameraChecks } from "./CameraChecks";

interface Props {
  taskId: string;
  initialQuery: string;
  initialLabel: string;
  /** Frame orientation from the Task Spec; sets the field of view used by the checks. */
  orientation: Orientation;
  onConfirmed: () => void | Promise<void>;
  onCancel?: () => void;
}

const HEADINGS = [0, 45, 90, 135, 180, 225, 270, 315];

// The map bundle loads only when it is shown.
const PlaceMapLazy = dynamic(() => import("./PlaceMap").then((m) => m.PlaceMap), { ssr: false });

export function LocationPicker({ taskId, initialQuery, initialLabel, orientation, onConfirmed, onCancel }: Props) {
  const paidApi = usePaidRequest();
  const { t } = useI18n();
  const mapAvailable = Boolean(publicEnv.googleMapsBrowserKey);

  const [query, setQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(false);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [selected, setSelected] = useState<PlaceCandidate | null>(null);
  const [searchUnavailable, setSearchUnavailable] = useState(false);

  const [shoot, setShoot] = useState<LatLng | null>(null);
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [label, setLabel] = useState(initialLabel);
  const [heading, setHeading] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [ackConflict, setAckConflict] = useState(false);
  const [confirmNear, setConfirmNear] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const manual = searchUnavailable || !mapAvailable;
  const manualPoint = parseLatLng(manualLat, manualLng);
  const shootPoint = manual ? manualPoint : shoot;
  // Recomputed on every change; estimates only, and nothing here moves the camera.
  const checks = shootPoint
    ? cameraChecks({ shoot: shootPoint, headingDeg: heading, target: selected, orientation })
    : [];
  // A major conflict can still be saved (as unresolved); ticking the box records it as acknowledged.
  const majorConflict = checks.some((c) => c.id === "heading" && c.level === "bad");
  const nearPlace = checks.some((c) => c.id === "near_place");

  async function search(e?: FormEvent) {
    e?.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await api<SearchOutcome>(`/api/location/search?q=${encodeURIComponent(query.trim())}`);
      setOutcome(res);
      // A single unambiguous result is preselected; the user still has to place the camera.
      setSelected(res.kind === "unique" && res.candidates.length === 1 ? res.candidates[0] : null);
      setShoot(null);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "not_configured") setSearchUnavailable(true);
      else setError(errorMessage(err, t));
    } finally {
      setSearching(false);
    }
  }

  async function confirm() {
    if (!shootPoint || !label.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await paidApi(`/api/tasks/${taskId}/location`, {
        method: "PUT",
        json: {
          label: label.trim(),
          shootLat: shootPoint.lat,
          shootLng: shootPoint.lng,
          shootHeadingDeg: heading,
          acknowledgeHeadingConflict: majorConflict && ackConflict,
          confirmNearPlace: nearPlace && confirmNear,
          userNotes: notes.trim() || null,
          googlePlace: selected
            ? {
                placeId: selected.placeId,
                displayName: selected.displayName,
                formattedAddress: selected.formattedAddress,
                lat: selected.lat,
                lng: selected.lng,
              }
            : null,
        },
      });
      await onConfirmed();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card">
      <div className="row spread">
        <h2>{t("loc.title")}</h2>
        {onCancel && (
          <button type="button" className="btn ghost sm" onClick={onCancel}>
            ×
          </button>
        )}
      </div>
      <p className="muted">{t("loc.lead")}</p>

      {!searchUnavailable && (
        <form className="row" onSubmit={search}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 200 }}
            placeholder={t("loc.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn" disabled={searching || query.trim().length < 2}>
            {searching ? t("loc.searching") : t("loc.search")}
          </button>
        </form>
      )}

      {outcome?.kind === "not_found" && <p className="note warn">{t("loc.notFound")}</p>}
      {outcome?.kind === "ambiguous" && <p className="note warn">{t("loc.ambiguous")}</p>}

      {outcome && outcome.candidates.length > 0 && (
        <div role="radiogroup" aria-label={t("loc.pick")} style={{ display: "grid", gap: 6 }}>
          {outcome.candidates.map((c) => (
            <label key={c.placeId} className="option" data-selected={selected?.placeId === c.placeId}>
              <input
                type="radio"
                name="place"
                checked={selected?.placeId === c.placeId}
                onChange={() => {
                  setSelected(c);
                  setShoot(null);
                }}
              />
              <span>
                <strong>{c.displayName}</strong>
                <br />
                <span className="faint">{c.formattedAddress}</span>
              </span>
            </label>
          ))}
          {/* Results are listed outside the map, so they carry Google Maps attribution. */}
          <span className="attribution">Google Maps</span>
        </div>
      )}

      {manual ? (
        <div className="grid2">
          <p className="note" style={{ gridColumn: "1 / -1" }}>
            {t("loc.manualHint")}
          </p>
          <label className="field">
            <span>{t("loc.lat")}</span>
            <input
              className="input mono"
              inputMode="decimal"
              value={manualLat}
              onChange={(e) => setManualLat(e.target.value)}
            />
          </label>
          <label className="field">
            <span>{t("loc.lng")}</span>
            <input
              className="input mono"
              inputMode="decimal"
              value={manualLng}
              onChange={(e) => setManualLng(e.target.value)}
            />
          </label>
        </div>
      ) : (
        selected && (
          <div style={{ display: "grid", gap: 8 }}>
            <div className="row spread">
              <span className="field">
                <span>{t("loc.shootPos")}</span>
              </span>
              <span className="mono faint">
                {shoot ? `${shoot.lat.toFixed(6)}, ${shoot.lng.toFixed(6)}` : t("loc.shootPosNotSet")}
              </span>
            </div>
            <p className="faint">{t("loc.shootPosHint")}</p>
            <PlaceMapLazy key={selected.placeId} center={selected} target={selected} shoot={shoot} onShoot={setShoot} />
          </div>
        )
      )}

      {(selected || manual) && (
        <>
          <label className="field">
            <span>{t("loc.label")}</span>
            <input className="input" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <div className="field">
            <span>{t("loc.heading")}</span>
            <div className="row">
              <select
                className="input"
                style={{ width: "auto" }}
                value={heading === null ? "" : String(heading)}
                onChange={(e) => setHeading(e.target.value === "" ? null : Number(e.target.value))}
              >
                <option value="">{t("loc.headingNone")}</option>
                {HEADINGS.map((h) => (
                  <option key={h} value={h}>
                    {compass(h)} · {h}°
                  </option>
                ))}
                {heading !== null && !HEADINGS.includes(heading) && (
                  <option value={heading}>{`${compass(heading)} · ${heading}°`}</option>
                )}
              </select>
            </div>
          </div>
          <CameraChecks checks={checks} onFaceTarget={setHeading} />
          {nearPlace && (
            <label className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
              <input type="checkbox" checked={confirmNear} onChange={(e) => setConfirmNear(e.target.checked)} />
              <span>{t("loc.confirmNearPlace")}</span>
            </label>
          )}
          {majorConflict && (
            <label className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
              <input type="checkbox" checked={ackConflict} onChange={(e) => setAckConflict(e.target.checked)} />
              <span>{t("dir.ackCheckbox")}</span>
            </label>
          )}
          <label className="field">
            <span>{t("loc.notes")}</span>
            <textarea
              className="input"
              style={{ minHeight: 70 }}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          {error && <p className="note bad">{error}</p>}
          <div className="row">
            <button
              type="button"
              className="btn primary"
              disabled={saving || !shootPoint || !label.trim()}
              onClick={confirm}
            >
              {saving ? t("loc.saving") : t("loc.confirm")}
            </button>
          </div>
        </>
      )}
      {!selected && !manual && error && <p className="note bad">{error}</p>}
    </section>
  );
}

function parseLatLng(lat: string, lng: string): LatLng | null {
  const a = Number(lat);
  const b = Number(lng);
  if (lat.trim() === "" || lng.trim() === "" || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a < -90 || a > 90 || b < -180 || b > 180) return null;
  return { lat: a, lng: b };
}
