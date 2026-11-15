"use client";
import { useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { publicEnv } from "@/lib/public-env";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** Only same-site paths are accepted as a post-login destination. */
function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/new";
}

export function LoginForm() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const configured = Boolean(publicEnv.supabaseUrl && publicEnv.supabaseKey);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const sb = supabaseBrowser();
    if (!sb) return;
    setState("sending");
    const redirect = new URL("/auth/callback", window.location.origin);
    redirect.searchParams.set("next", safeNext());
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect.toString() } });
    if (error) {
      setError(error.message);
      setState("error");
    } else {
      setState("sent");
    }
  }

  return (
    <div className="wrap narrow">
      <form className="card" onSubmit={submit} style={{ maxWidth: 420 }}>
        <h1 style={{ fontSize: 28 }}>{t("login.title")}</h1>
        {!configured ? (
          <p className="note warn">{t("login.notConfigured")}</p>
        ) : state === "sent" ? (
          <p className="note ok">{t("login.sent")}</p>
        ) : (
          <>
            <p className="muted">{t("login.lead")}</p>
            <label className="field">
              <span>{t("login.email")}</span>
              <input
                className="input"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            {error && <p className="note bad">{error}</p>}
            <button className="btn primary" disabled={state === "sending" || !email}>
              {t("login.send")}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
