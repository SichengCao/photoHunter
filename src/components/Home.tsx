"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Integration } from "@/env";
import { useI18n } from "@/lib/i18n";

const ORDER: Integration[] = ["supabase", "anthropic", "google_places", "google_maps_js"];

export function Home() {
  const { t } = useI18n();
  const [status, setStatus] = useState<Record<Integration, boolean> | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((b) => setStatus(b.integrations))
      .catch(() => setStatus(null));
  }, []);

  return (
    <div className="wrap narrow">
      <section className="card" style={{ padding: 28, gap: 16 }}>
        <h1>{t("home.title")}</h1>
        <p className="muted">{t("home.lead")}</p>
        <div className="row">
          <Link href="/new" className="btn primary">
            {t("home.cta")}
          </Link>
        </div>
      </section>
      <section className="card">
        <h2>{t("home.setup")}</h2>
        <ul className="list-plain">
          {ORDER.map((k) => (
            <li key={k} className="row spread">
              <span>{t(`integration.${k}`)}</span>
              {status ? (
                <span className={`badge ${status[k] ? "real" : "warn"}`}>
                  {status[k] ? t("integration.ok") : t("integration.missing")}
                </span>
              ) : (
                <span className="faint">…</span>
              )}
            </li>
          ))}
        </ul>
        <p className="faint">{t("home.setupHint")}</p>
      </section>
    </div>
  );
}
