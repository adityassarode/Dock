import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startServer, pageFor, open, send, posted } from "./harness.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
let server, origin, browser;
before(async () => {
  ({ server, origin } = await startServer());
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

const state = { t: "data", projects: [], sets: [], trusted: true, supported: true, sessions: [], terminals: [], checks: [] };
async function start(t, data) {
  const html = pageFor(origin, {
    title: "Overview",
    css: ["overview/style.css"],
    scripts: ["overview/main.js"],
    body: '<main id="app"></main>',
  });
  const { ctx, page, errors } = await open(browser, origin, html, { width: 420, height: 640 });
  t.after(async () => {
    await ctx.close();
    assert.deepEqual(errors, []);
  });
  await send(page, { ...state, ...data });
  return page;
}

test("Overview searches saved locations, displays untrusted text literally and routes resume", async (t) => {
  const page = await start(t, {
    tab: "projects",
    projects: [
      { id: "a", name: "<img src=x>", path: "/a", pause: { step: "Add test", file: "src/api.ts", line: 7, at: 1 } },
      { id: "b", name: "Other", path: "/b" },
    ],
  });
  await page.getByRole("searchbox").fill("@paused api.ts");
  assert.equal(await page.locator("img").count(), 0);
  assert.equal(await page.getByText("Other").count(), 0);
  await page.getByRole("button", { name: "Resume" }).click();
  assert.deepEqual(await posted(page, "resume"), [{ t: "resume", id: "a" }]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test("Restricted services stay disabled and shell events update the active tab", async (t) => {
  const page = await start(t, { tab: "services", trusted: false });
  assert.match(await page.locator("main").innerText(), /Restricted workspace/);
  assert.equal(await page.getByText("Configure…").count(), 0);
  await page.getByText("Agent sessions").click();
  await send(page, { ...state, sessions: [{ name: "Codex", started: Date.now(), status: "Running", terminal: "1" }] });
  assert.match(await page.locator("main").innerText(), /1 running/);
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  assert.deepEqual(await posted(page, "terminal"), [{ t: "terminal", id: "1" }]);
});

test("Evaluation filters isolate regressions and clear removes the report", async (t) => {
  const page = await start(t, { tab: "evaluations" });
  const stats = { name: "Sample", passed: 1, total: 2 };
  await send(page, {
    t: "report",
    report: {
      base: stats,
      next: stats,
      cases: [
        { id: "x", result: "Regression", before: { pass: true }, after: { pass: false } },
        { id: "y", result: "Recovery" },
      ],
    },
  });
  await page.getByText("Regression · 1").click();
  assert.equal(await page.locator("td").getByText("Recovery", { exact: true }).count(), 0);
  assert.equal(await page.locator("td").getByText("Regression", { exact: true }).count(), 1);
  await page.getByText("Clear", { exact: true }).click();
  assert.equal((await posted(page, "clearReport")).length, 1);
  await send(page, { t: "report" });
  assert.equal(await page.locator("table").count(), 0);
});

test("active filters can be toggled off, missing folders can be located and sets opened", async (t) => {
  const page = await start(t, {
    tab: "projects",
    projects: [{ id: "p", name: "API", path: "/missing", missing: true }],
    sets: [{ id: "s", name: "Stack", count: 1 }],
  });
  await page.getByRole("searchbox").fill("@MISSING");
  const filter = page.getByText("@missing", { exact: true });
  assert.equal(await filter.getAttribute("aria-pressed"), "true");
  await filter.click();
  assert.equal(await page.getByRole("searchbox").inputValue(), "");
  await page.getByText("Locate folder…").click();
  await page.getByText("Open set").click();
  assert.deepEqual(await posted(page, "relink"), [{ t: "relink", id: "p" }]);
  assert.deepEqual(await posted(page, "openSet"), [{ t: "openSet", id: "s" }]);
});

test("narrow evaluation results keep labels and warn when IDs do not match", async (t) => {
  const page = await start(t, { tab: "evaluations" });
  await page.setViewportSize({ width: 320, height: 640 });
  const stats = { name: "report".repeat(18), passed: 1, total: 1 };
  await send(page, {
    t: "report",
    report: {
      base: stats,
      next: stats,
      cases: [
        { id: "a", result: "Added", after: { pass: true } },
        { id: "b", result: "Removed", before: { pass: true } },
      ],
    },
  });
  assert.match(await page.locator("main").innerText(), /No case IDs match/);
  assert.equal(await page.locator("td[data-label='Latency']").count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
