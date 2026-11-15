"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function TopBar() {
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    sb.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
    const { data } = sb.auth.onAuthStateChange((_e, session) => setEmail(session?.user.email ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  async function signOut() {
    await supabaseBrowser()?.auth.signOut();
    router.push("/");
    router.refresh();
  }

  const nav = [
    { href: "/new", label: t("nav.new") },
    { href: "/tasks", label: t("nav.tasks") },
  ];
  const links = (current: string | null) =>
    nav.map((n) => (
      <Link key={n.href} href={n.href} aria-current={current?.startsWith(n.href) ? "page" : undefined}>
        {n.label}
      </Link>
    ));

  return (
    <header className="top">
      <div className="top-in">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden />
          LocaShot
        </Link>
        <nav className="nav" aria-label="Main">
          {/* The current path is request-time data, so the highlighted state streams in. */}
          <Suspense fallback={links(null)}>
            <ActiveLinks render={links} />
          </Suspense>
        </nav>
        <div className="seg" role="group" aria-label="Language">
          <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
            EN
          </button>
          <button type="button" aria-pressed={lang === "zh"} onClick={() => setLang("zh")}>
            中文
          </button>
        </div>
        {email ? (
          <button type="button" className="btn ghost sm" onClick={signOut} title={email}>
            {t("nav.signOut")}
          </button>
        ) : (
          <Link href="/login" className="btn sm">
            {t("nav.signIn")}
          </Link>
        )}
      </div>
    </header>
  );
}

function ActiveLinks({ render }: { render: (current: string | null) => React.ReactNode }) {
  return render(usePathname());
}
