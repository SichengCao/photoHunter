// Browser regression against the actual production UI with intercepted API fixtures.
// No Supabase login, cloud writes or paid providers. This is UI coverage, not live E2E.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium, type Browser } from "playwright-core";
import { interpretFixture, planFixture } from "../fixtures.js";
import { specFromInterpretation, specWithPlan, TaskSpec } from "../../src/modules/task/spec.js";
import { locationForSpec, publishBlockers, shootingDirection } from "../../src/modules/task/direction.js";
import type { TaskDetail } from "../../src/modules/task/service.js";

const port = Number(process.env.BROWSER_TEST_PORT ?? 3117);
const base = `http://127.0.0.1:${port}`;
const out = path.resolve("eval/browser/offline");
fs.mkdirSync(out, { recursive: true });
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)],
  {
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "";
server.stdout.on("data", (d) => {
  logs += d;
});
server.stderr.on("data", (d) => {
  logs += d;
});
let browser: Browser | undefined;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.CI ? {} : { channel: "chrome" }) });
  const context = await browser.newContext({ viewport: { width: 1360, height: 1000 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const writes: string[] = [];
  const results: string[] = [];
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(ready, logs);
  await context.addInitScript(() => {
    localStorage.setItem("ls-lang", "en");
    localStorage.setItem("ls-sbmode", "simple");
  });
  const spec = TaskSpec.parse(specWithPlan(specFromInterpretation(interpretFixture(), "openai"), planFixture(), null));
  const now = new Date().toISOString();
  const detail: TaskDetail = {
    task: {
      id: "00000000-0000-0000-0000-000000000001",
      buyerId: "buyer",
      status: "planned",
      title: "Lucky",
      requestText: "Film Lucky",
      requestLang: "en",
      difficulty: "T2",
      orientation: "vertical",
      totalDurationSec: 8,
      currentSpecVersion: 2,
      safetyVerdict: "allow",
      safetyReason: null,
      createdAt: now,
      updatedAt: now,
    },
    spec,
    location: {
      id: "loc",
      taskId: "00000000-0000-0000-0000-000000000001",
      revision: 1,
      label: "Lucky",
      shootLat: 43.0719,
      shootLng: -89.3995,
      shootHeadingDeg: 45,
      userNotes: null,
      googlePlaceId: "place",
      googleCache: {
        place: { displayName: "Lucky", formattedAddress: "Madison", lat: 43.0723, lng: -89.3995 },
        streetView: { status: "none" },
      },
      googleCachedUntil: new Date(Date.now() + 86400000).toISOString(),
      headingConflict: "none",
      headingConflictResolvedAt: null,
      nearPlace: false,
      nearPlaceConfirmedAt: null,
      confirmedAt: now,
    },
    planLocationRevision: 1,
    aiCalls: [],
    direction: null,
    publishBlockers: [],
  };
  const taskPath = `/api/tasks/${detail.task.id}`;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() !== "GET") writes.push(`${req.method()} ${pathname}`);
    if (pathname === taskPath && req.method() === "GET") {
      const loc = locationForSpec(detail.location, detail.spec);
      detail.direction = loc ? shootingDirection(loc, loc.googleCache) : null;
      detail.publishBlockers = publishBlockers(detail.task, detail.spec, detail.location, detail.planLocationRevision);
      return route.fulfill({ json: detail });
    }
    if ([`${taskPath}/versions/1`, `${taskPath}/versions/2`].includes(pathname) && req.method() === "GET")
      return route.fulfill({ json: { version: 2, spec, revision: null, current: true } });
    if (pathname === `${taskPath}/versions` && req.method() === "GET")
      return route.fulfill({
        json: {
          versions: [2, 1].map((version) => ({
            version,
            source: version === 2 ? "ai_plan" : "ai_interpret",
            schemaVersion: 3,
            revision: null,
            createdAt: now,
          })),
        },
      });
    if (pathname === "/api/health") return route.fulfill({ json: { integrations: {} } });
    errors.push(`Unexpected request ${req.method()} ${pathname}`);
    await route.abort();
  });
  await page.goto(`${base}/tasks/${detail.task.id}`);
  await page.getByTestId("editbar").waitFor();
  await page.getByTestId("edit-spec").click();
  const loc = page.getByTestId("location-summary");
  const before = await loc.innerText();
  await page.getByTestId("orientation").selectOption("horizontal");
  assert.equal(await loc.getAttribute("data-orientation"), "horizontal");
  assert.notEqual(await loc.innerText(), before, "camera checks still use saved orientation");
  assert.equal(await page.getByTestId("shot-preview").getAttribute("data-orientation"), "horizontal");
  await page.getByTestId("orientation").selectOption("");
  assert.equal(await page.locator('[data-blocker="orientation_unspecified"]').count(), 1);
  await page.getByRole("button", { name: "↶ Undo", exact: true }).click();
  assert.equal(await page.locator('[data-blocker="orientation_unspecified"]').count(), 0);
  assert.equal(await loc.getAttribute("data-orientation"), "horizontal");
  assert.equal(await loc.getByRole("button", { name: "Change location", exact: true }).isDisabled(), true);
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  assert.equal(await loc.getAttribute("data-orientation"), "vertical");
  assert.equal(writes.length, 0, "manual drafts must not send writes or AI requests");
  results.push(
    "draft orientation updates preview, camera checks and readiness; undo/discard stay in sync without network writes",
  );
  await page.screenshot({ path: path.join(out, "draft-checks.png"), fullPage: true });

  // Confirm the SVG is animated by reading actual rendered viewBoxes.
  await page.getByTestId("sequence").locator('[data-shot="s2"]').click();
  await page.getByTestId("shot-preview").getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByTestId("shot-preview").locator("svg").first();
  const startBox = await preview.getAttribute("viewBox");
  await page.waitForTimeout(600);
  assert.notEqual(await preview.getAttribute("viewBox"), startBox, "moving shot preview is frozen");
  results.push("push shot preview animates its rendered camera framing");

  detail.location!.revision = 2;
  await page.reload();
  await page.locator('[data-blocker="plan_stale"]').waitFor();
  await page.screenshot({ path: path.join(out, "stale-plan.png"), fullPage: true });
  results.push("old location plan remains visibly stale");

  detail.task.status = "archived";
  await page.reload();
  await page.locator('[data-blocker="archived"]').waitFor();
  assert.equal(await page.getByTestId("edit-spec").isDisabled(), true);
  assert.equal(
    await page
      .getByTestId("location-summary")
      .getByRole("button", { name: "Change location", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(await page.getByRole("button", { name: "Regenerate plan", exact: true }).count(), 0);
  await page.getByTestId("versions").locator("summary").click();
  await page.getByRole("button", { name: "Restore v1", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Restore v1", exact: true }).isDisabled(), true);
  await page.screenshot({ path: path.join(out, "archived.png"), fullPage: true });
  results.push("archived workspace is read-only");
  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ passed: results, errors, writes }, null, 2));
  console.log(`${results.length} browser checks passed. Screenshots: ${out}`);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
