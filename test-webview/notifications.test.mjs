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

const file = ".chroma/db/" + "a".repeat(100) + "/level.bin";
const sample = [
  {
    id: "env",
    project: "API",
    projectId: "p",
    go: "file",
    file: ".env",
    severity: "high",
    title: "Sensitive file is not ignored",
    detail: "Review rules",
    fix: { targetDir: "", patterns: [".env", "!.env.example"] },
  },
  {
    id: "key",
    project: "API",
    projectId: "p",
    go: "file",
    file: ".env",
    line: 1,
    severity: "high",
    title: "Groq API key written in code",
    detail: "Rotate exposed keys",
  },
  {
    id: "cache",
    project: "API",
    projectId: "p",
    go: "project",
    severity: "medium",
    title: "Generated folders",
    files: ["src/__pycache__"],
    detail: "Cache",
  },
  {
    id: "bin",
    project: "Lab",
    projectId: "l",
    go: "file",
    file,
    severity: "info",
    title: "Model file",
    detail: "Consider Git LFS",
  },
  {
    id: "edit",
    project: "Lab",
    projectId: "l",
    go: "project",
    severity: "info",
    title: "Uncommitted changes",
    detail: "Review changes",
  },
  {
    id: "fine",
    project: "Local",
    projectId: "local",
    go: "project",
    severity: "ok",
    title: "Local looks good",
    detail: "No changes",
  },
];
const data = { t: "data", items: sample, projects: 3, trusted: true };
async function start(t, message = data) {
  const html = pageFor(origin, {
    title: "Notifications",
    css: ["notifications/style.css"],
    scripts: ["notifications/main.js"],
    body: '<main id="app"></main>',
  });
  const { ctx, page, errors } = await open(browser, origin, html, { width: 360, height: 700 });
  t.after(async () => {
    await ctx.close();
    assert.deepEqual(errors, []);
  });
  await send(page, message);
  return page;
}
test("Notifications group the five alerts, wrap long paths, and filter by project, severity and text", async (t) => {
  const page = await start(t);
  assert.equal(await page.locator("article").count(), 5);
  assert.equal(await page.locator("h2").count(), 3);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("searchbox").fill("level.bin");
  assert.equal(await page.locator("article").count(), 1);
  await page.getByRole("searchbox").fill("");
  await page.getByLabel("Filter by project").selectOption("p");
  await page.getByLabel("Filter by priority").selectOption("high");
  assert.equal(await page.locator("article").count(), 2);
  await page.getByText("Open file", { exact: true }).click();
  assert.deepEqual(await posted(page, "go"), [{ t: "go", id: "key" }]);
});
test("Review reveals the patterns inline and sends only the finding ID on explicit apply", async (t) => {
  const page = await start(t);
  await page.getByText("Review fix").click();
  assert.match(await page.locator("pre").innerText(), /!.env.example/);
  assert.equal((await posted(page, "fix")).length, 0);
  await page.getByText("Apply to .gitignore").click();
  assert.deepEqual(await posted(page, "fix"), [{ t: "fix", id: "env" }]);
  await send(page, { ...data, trusted: false });
  assert.equal(await page.getByText("Apply to .gitignore").count(), 0);
  assert.match(await page.locator("main").innerText(), /Trust this workspace/);
});
test("Dismiss, restore and re-open the inbox without rendering repository HTML", async (t) => {
  const item = { ...sample[0], title: "<img src=x>", detail: "<script>bad</script>" };
  const page = await start(t, { ...data, items: [item] });
  await page.locator(".summary").click();
  assert.equal(await page.locator("main img,main script").count(), 0);
  await page.locator(".close").click();
  assert.deepEqual(await posted(page, "dismiss"), [{ t: "dismiss", id: item.id }]);
  await send(page, { ...data, items: [{ ...item, hidden: true }] });
  await page.getByText("Hidden", { exact: false }).first().click();
  await page.getByText("Restore", { exact: true }).click();
  assert.deepEqual(await posted(page, "restore"), [{ t: "restore", id: item.id }]);
  await send(page, { ...data, resetView: true });
  assert.equal(await page.locator("article").count(), 5);
});
