// One-time sign-in for browser tests: opens Chrome on the login page with the test profile.
// Enter your email, then open the magic link IN THIS WINDOW (copy it from the email and paste
// it into the address bar). The window closes by itself once you are signed in.
import { BASE, launch } from "./browser.mjs";

const ctx = await launch(false);
// A banner on every page of this window, so it is not confused with the everyday browser.
await ctx.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const b = document.createElement("div");
    b.textContent = "LocaShot 测试窗口 / test window — 在这里登录，并把登录链接粘贴到这个窗口的地址栏";
    b.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:10px;background:#f0a83a;color:#1b1206;font:600 15px system-ui;text-align:center";
    document.body.appendChild(b);
  });
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.bringToFront();
await page.goto(`${BASE}/login?next=/tasks`);
console.log("Sign in in the Chrome window (paste the magic link into its address bar). Waiting up to 30 minutes…");
await page.waitForURL((u) => u.pathname === "/tasks" || u.pathname === "/new", { timeout: 1_800_000 });
const signedIn = await page.evaluate(async () => (await fetch("/api/tasks")).status);
console.log(signedIn === 200 ? "Signed in. The session is saved in .browser-profile/." : `Unexpected status ${signedIn}`);
await ctx.close();
