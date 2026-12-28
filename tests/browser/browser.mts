// Shared setup for authenticated browser tests: the local Google Chrome, driven by
// playwright-core, with its own profile in .browser-profile/ (git-ignored). The buyer signs
// in once with `npm run browser:login`; the session cookie then stays in that profile.
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";

export const BASE = process.env.APP_URL ?? "http://localhost:3000";
export const PROFILE = path.resolve(process.cwd(), ".browser-profile");

export async function launch(headless = true): Promise<BrowserContext> {
  return chromium.launchPersistentContext(PROFILE, {
    channel: "chrome",
    headless,
    viewport: { width: 1360, height: 900 },
    locale: "en-US",
  });
}

/** Fails clearly when the profile has no session yet. */
export async function signedInPage(ctx: BrowserContext): Promise<Page> {
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(`${BASE}/tasks`);
  if (new URL(page.url()).pathname.startsWith("/login")) {
    throw new Error("Not signed in. Run `npm run browser:login` once and sign in in the window that opens.");
  }
  return page;
}

/** JSON API call made by the page itself, so it carries the buyer's session cookie. */
export async function pageApi<T>(page: Page, url: string, method = "GET", body?: unknown): Promise<{ status: number; json: T }> {
  return page.evaluate(
    async ([u, m, b]) => {
      const res = await fetch(u as string, {
        method: m as string,
        headers: b === undefined ? undefined : { "Content-Type": "application/json" },
        body: b === undefined ? undefined : JSON.stringify(b),
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    [url, method, body] as const,
  ) as Promise<{ status: number; json: T }>;
}
