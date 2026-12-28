// Authenticated browser tests against the running app (npm run dev), signed in as the buyer
// saved in .browser-profile/ (npm run browser:login).
//
//   npm run test:browser                 smoke test (real AI plan) + editor tests on that task
//   TASK_ID=<uuid> npm run test:browser  editor tests only, on an existing planned task
//
// The smoke test creates one task and makes three AI calls (about $0.03). Editor tests never
// call the AI; this is asserted from the page's network traffic. Screenshots go to
// eval/browser/<date>/.
import fs from "node:fs";
import path from "node:path";
import type { Page, Request } from "playwright-core";
import { BASE, launch, pageApi, signedInPage } from "./browser.mjs";

const OUT = path.resolve("eval/browser", new Date().toISOString().slice(0, 10));
fs.mkdirSync(OUT, { recursive: true });

const LUCKY_REQUEST =
  "I need an 8-second vertical video outside Lucky Apartments in Madison, WI. Start with a wide shot showing the building, slowly move the camera forward toward the entrance, then pan left to show the surrounding street. The footage should be stable, recorded during the daytime, and clearly show the building entrance.";
const LUCKY_PLACE = {
  placeId: "browser-test-lucky",
  displayName: "Lucky Apartments",
  formattedAddress: "773 W Johnson St, Madison, WI 53715",
  lat: 43.0723,
  lng: -89.3995,
};

const results: { name: string; ok: boolean; detail?: string }[] = [];
async function step(name: string, f: () => Promise<void>) {
  const t0 = Date.now();
  try {
    await f();
    results.push({ name, ok: true, detail: `${((Date.now() - t0) / 1000).toFixed(1)} s` });
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.push({ name, ok: false, detail: e instanceof Error ? e.message.split("\n")[0] : String(e) });
    console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message.split("\n").slice(0, 3).join("\n      ") : e}`);
  }
}
function expect(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });

interface Version {
  version: number;
  source: string;
  revision: { source: string; baseVersion: number | null; summary: string } | null;
}
interface Detail {
  task: { currentSpecVersion: number; status: string };
  spec: { shots: { id: string; name: string; movement: { type: string; direction: string }; durationSec: number }[] };
}

const ctx = await launch(true);
const page = await signedInPage(ctx);
await page.evaluate(() => localStorage.setItem("ls-lang", "en"));
await page.evaluate(() => localStorage.setItem("ls-sbmode", "simple"));

let taskId = process.env.TASK_ID ?? "";

if (!taskId) {
  console.log("Smoke test: initial AI plan through the website");
  await step("create task (AI screen + interpret)", async () => {
    const r = await pageApi<{ taskId: string }>(page, "/api/tasks", "POST", { requestText: LUCKY_REQUEST });
    expect(r.status === 201 || r.status === 200, `create returned ${r.status}: ${JSON.stringify(r.json)}`);
    taskId = r.json.taskId;
  });
  await step("confirm location", async () => {
    const r = await pageApi(page, `/api/tasks/${taskId}/location`, "POST", {
      label: "Lucky Apartments",
      shootLat: 43.0719,
      shootLng: -89.3995,
      googlePlace: LUCKY_PLACE,
    });
    expect(r.status < 300, `location returned ${r.status}: ${JSON.stringify(r.json)}`);
  });
  await step("generate plan (AI) via add_spec_revision", async () => {
    const r = await pageApi(page, `/api/tasks/${taskId}/plan`, "POST");
    expect(r.status < 300, `plan returned ${r.status}: ${JSON.stringify(r.json)}`);
    const v = await pageApi<{ versions: Version[] }>(page, `/api/tasks/${taskId}/versions`);
    const top = v.json.versions[0];
    expect(top.version === 2 && top.source === "ai_plan", `latest version ${JSON.stringify(top)}`);
    expect(top.revision?.source === "ai_plan" && top.revision.baseVersion === 1, `revision metadata ${JSON.stringify(top.revision)}`);
    console.log(`      v2 revision: ${top.revision.summary}`);
  });
}
expect(taskId, "no task to test on");
console.log(`Editor tests on ${BASE}/tasks/${taskId}`);

// Every request the page makes from here on; editing must not reach the AI endpoints.
const requests: { method: string; url: string }[] = [];
page.on("request", (r: Request) => {
  const u = new URL(r.url());
  if (u.pathname.startsWith("/api/")) requests.push({ method: r.method(), url: u.pathname });
});
const aiRequests = () => requests.filter((r) => r.method === "POST" && (/\/plan$/.test(r.url) || r.url === "/api/tasks"));

const detail = async () => (await pageApi<Detail>(page, `/api/tasks/${taskId}`)).json;
const saveState = () => page.getByTestId("save-state").innerText();
const issueCodes = async () => page.getByTestId("issues").locator("[data-code]").evaluateAll((els) => els.map((e) => e.getAttribute("data-code")));

const start = await detail();
const v0 = start.task.currentSpecVersion;
const pushShot = start.spec.shots.find((s) => s.movement.type === "push") ?? start.spec.shots[1] ?? start.spec.shots[0];

await page.goto(`${BASE}/tasks/${taskId}`);
await page.getByTestId("editbar").waitFor();

await step("renders saved state, Simple mode, every shot in the sequence", async () => {
  expect((await saveState()).includes(`version ${v0}`), `save state: ${await saveState()}`);
  await page.getByTestId("mode-simple").waitFor();
  const cards = await page.getByTestId("sequence").locator("[data-shot]").count();
  expect(cards === start.spec.shots.length, `${cards} cards for ${start.spec.shots.length} shots`);
  await shot(page, "01-simple-saved");
});

await step("Simple: change the push to a pan; previews, instructions and checks follow", async () => {
  await page.locator(`[data-testid=sequence] [data-shot="${pushShot.id}"]`).click();
  await page.getByRole("button", { name: "Pan left", exact: true }).click();
  const summary = await page.getByTestId("move-summary").innerText();
  expect(/Pan · left/.test(summary), `move summary: ${summary}`);
  const reads = await page.getByTestId("creator-reads").innerText();
  expect(/Pan · left/.test(reads), `creator reads: ${reads.slice(0, 80)}`);
  const card = await page.locator(`[data-testid=sequence] [data-shot="${pushShot.id}"]`).innerText();
  expect(/Pan · left/.test(card), `sequence card: ${card}`);
  const codes = await issueCodes();
  expect(codes.includes("instructions_review"), `issues: ${codes}`);
  expect((await saveState()).includes("1 unsaved"), `save state: ${await saveState()}`);
  // The preview animates the new move: a pan keeps the frame size and moves sideways.
  await page.getByTestId("shot-preview").getByRole("button", { name: "Preview" }).click();
  await page.waitForTimeout(400);
  const vb1 = await page.getByTestId("shot-preview").locator("svg").first().getAttribute("viewBox");
  await page.waitForTimeout(900);
  const vb2 = await page.getByTestId("shot-preview").locator("svg").first().getAttribute("viewBox");
  const [x1, , w1] = vb1!.split(" ").map(Number);
  const [x2, , w2] = vb2!.split(" ").map(Number);
  expect(Math.abs(w1 - w2) < 1 && x2 < x1, `pan left preview viewBox ${vb1} → ${vb2}`);
  await shot(page, "02-simple-pan");
});

await step("Simple: duration +0.5 s updates the sequence total and flags the length", async () => {
  const before = await page.getByTestId("sequence-total").innerText();
  await page.getByRole("button", { name: "+0.5 s" }).click();
  await page.getByRole("button", { name: "+0.5 s" }).click();
  const after = await page.getByTestId("sequence-total").innerText();
  expect(before !== after, `total unchanged: ${after}`);
  expect((await issueCodes()).includes("duration_mismatch"), `issues: ${await issueCodes()}`);
});

await step("switching to Advanced keeps unsaved edits and the selected shot", async () => {
  const state = await saveState();
  await page.getByRole("button", { name: "⚙ Advanced" }).click();
  await page.getByTestId("mode-advanced").waitFor();
  expect((await saveState()) === state, `save state changed: ${state} → ${await saveState()}`);
  const pressed = await page.locator(`[data-testid=timeline] [data-shot="${pushShot.id}"]`).getAttribute("aria-pressed");
  expect(pressed === "true", "selected shot lost");
  const insp = page.getByTestId("inspector");
  expect((await insp.getByRole("button", { name: "Pan", exact: true }).getAttribute("aria-pressed")) === "true", "inspector does not show Pan");
  await shot(page, "03-advanced");
});

await step("Advanced: reorder, then undo and redo", async () => {
  const order = () => page.getByTestId("timeline").locator("[data-shot]").evaluateAll((els) => els.map((e) => e.getAttribute("data-shot")));
  const o1 = await order();
  await page.getByTestId("inspector").getByRole("button", { name: "Later →" }).click().catch(async () => {
    await page.getByTestId("inspector").getByRole("button", { name: "← Earlier" }).click();
  });
  const o2 = await order();
  expect(JSON.stringify(o1) !== JSON.stringify(o2), "order did not change");
  await page.getByRole("button", { name: "↶ Undo" }).click();
  expect(JSON.stringify(await order()) === JSON.stringify(o1), "undo did not restore the order");
  await page.getByRole("button", { name: "↷ Redo" }).click();
  expect(JSON.stringify(await order()) === JSON.stringify(o2), "redo did not reapply");
  await page.getByRole("button", { name: "↶ Undo" }).click();
});

await step("Advanced: edit instructions clears the instructions warning", async () => {
  const box = page.getByTestId("instructions");
  await box.fill("Pan left slowly from the entrance to the street\nKeep the horizon level");
  await box.blur();
  const codes = await issueCodes();
  expect(!codes.includes("instructions_review"), `still flagged: ${codes}`);
  const reads = await page.getByTestId("creator-reads").innerText();
  expect(reads.includes("Keep the horizon level"), "creator view did not update");
});

await step("back to Simple: everything is still there", async () => {
  await page.getByRole("button", { name: "Simple", exact: true }).click();
  await page.getByTestId("mode-simple").waitFor();
  expect(/Pan · left/.test(await page.getByTestId("move-summary").innerText()), "pan lost after mode switch");
  expect((await page.getByTestId("creator-reads").innerText()).includes("Keep the horizon level"), "instructions lost");
});

await step("requirements: orientation change re-frames the previews and needs confirmation", async () => {
  await page.getByTestId("edit-spec").click();
  await page.getByTestId("orientation").selectOption("horizontal");
  const o = await page.getByTestId("shot-preview").getAttribute("data-orientation");
  expect(o === "horizontal", `preview orientation ${o}`);
  expect((await issueCodes()).includes("constraint_changed"), "no constraint warning");
  await shot(page, "04-orientation");
  await page.getByTestId("orientation").selectOption("vertical");
  await page.getByTestId("edit-spec").click();
});

await step("criteria: add a buyer requirement; AI suggestions are optional; standards are locked", async () => {
  const crit = page.getByTestId("criteria").first();
  await crit.getByRole("textbox", { name: "Add requirement" }).fill("The street sign is readable at the end");
  await crit.getByRole("button", { name: "Add requirement" }).click();
  const row = crit.locator('[data-category="buyer_explicit"]', { hasText: "" }).last();
  expect(await row.count(), "buyer requirement not added");
  const locked = await crit.locator('[data-category="technical_required"] input').count();
  expect(locked === 0, "a platform standard criterion is editable");
  const optional = crit.locator('[data-category="ai_recommended"]');
  if (await optional.count()) {
    await optional.first().getByRole("button", { name: "Make required" }).click();
  }
});

await step("no AI request while editing", async () => {
  expect(aiRequests().length === 0, `AI requests: ${JSON.stringify(aiRequests())}`);
  expect(!requests.some((r) => r.method === "POST"), `unexpected writes: ${JSON.stringify(requests.filter((r) => r.method === "POST"))}`);
});

let saved = 0;
await step("review shows the diff; save needs confirmation; creates a new version", async () => {
  await page.getByRole("button", { name: "Review and save" }).click();
  const review = page.getByTestId("save-review");
  await review.waitFor();
  const diff = await review.getByTestId("diff").innerText();
  expect(/Camera move/.test(diff) && /Pan/.test(diff), `diff: ${diff.slice(0, 200)}`);
  await shot(page, "05-review");
  const save = page.getByTestId("save");
  expect(await save.isDisabled(), "save allowed before confirming warnings");
  await page.getByTestId("ack").check();
  await save.click();
  await page.waitForFunction((v) => document.querySelector("[data-testid=save-state]")?.textContent?.includes(`version ${v + 1}`), v0, {
    timeout: 15_000,
  });
  saved = v0 + 1;
  const v = await pageApi<{ versions: Version[] }>(page, `/api/tasks/${taskId}/versions`);
  expect(v.json.versions[0].version === saved && v.json.versions[0].source === "user_edit", `latest ${JSON.stringify(v.json.versions[0])}`);
  const d = await detail();
  expect(d.spec.shots.find((s) => s.id === pushShot.id)?.movement.type === "pan", "saved spec is not a pan");
});

await step("discard throws away unsaved edits", async () => {
  await page.getByRole("button", { name: "+0.5 s" }).click();
  expect((await saveState()).includes("unsaved"), "edit not registered");
  await page.getByRole("button", { name: "Discard changes" }).click();
  expect((await saveState()).includes(`version ${saved}`), `after discard: ${await saveState()}`);
});

await step("version history: compare two versions and restore the original plan", async () => {
  await page.getByTestId("versions").locator("summary").click();
  await page.getByTestId("versions").locator(`[data-version="${v0}"]`).waitFor();
  await page.getByTestId("compare-from").selectOption(String(v0));
  await page.getByTestId("compare-to").selectOption(String(saved));
  const diff = await page.getByTestId("versions").getByTestId("diff").innerText();
  expect(/Pan/.test(diff), `compare diff: ${diff.slice(0, 160)}`);
  await shot(page, "06-history");
  await page.getByTestId("versions").getByRole("button", { name: `Restore v${v0}` }).click();
  await page.waitForFunction((v) => document.querySelector("[data-testid=save-state]")?.textContent?.includes(`version ${v}`), saved + 1, {
    timeout: 15_000,
  });
  const d = await detail();
  expect(d.spec.shots.find((s) => s.id === pushShot.id)?.movement.type === pushShot.movement.type, "restore did not bring back the original move");
  const v = await pageApi<{ versions: Version[] }>(page, `/api/tasks/${taskId}/versions`);
  expect(v.json.versions.some((x) => x.version === saved), "the saved version disappeared");
  expect(v.json.versions[0].source === "restore", `latest ${v.json.versions[0].source}`);
});

await step("a stale tab cannot overwrite a newer version", async () => {
  await page.getByRole("button", { name: "+0.5 s" }).click();
  // Another tab saves first (simulated by restoring through the API).
  const cur = (await detail()).task.currentSpecVersion;
  await pageApi(page, `/api/tasks/${taskId}/versions/restore`, "POST", { version: saved, baseVersion: cur });
  await page.getByRole("button", { name: "Review and save" }).click();
  const ack = page.getByTestId("ack");
  if (await ack.count()) await ack.check();
  await page.getByTestId("save").click();
  await page.getByText("was saved elsewhere").waitFor({ timeout: 10_000 });
  await shot(page, "07-conflict");
});

await ctx.close();
const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ taskId, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed · screenshots in ${path.relative(process.cwd(), OUT)}`);
process.exit(failed.length ? 1 : 0);
