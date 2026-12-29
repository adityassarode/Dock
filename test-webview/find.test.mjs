import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startServer, FIND_PAGE, open, send, posted, clearPosted } from "./harness.mjs";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { throw new Error("These tests need Playwright: run `npm i --no-save playwright` and `npx playwright install chromium`."); }
let server, origin, browser;
before(async () => { ({ server, origin } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const fresh = (name, extra = {}) => ({ path: "/home/u/" + name, display: "~/" + name, name, kind: "Python", source: "pyproject.toml", viaSymlink: false, removedEarlier: false, ...extra });
const result = (over = {}) => ({ t: "result", fresh: [], already: [], unreadable: [], missingRoots: [], scanned: [{ path: "~/Projects", why: "Common projects folder" }], folders: 1204, truncated: undefined, cancelled: false, seconds: 3.2, ...over });
async function start() {
  const o = await open(browser, origin, FIND_PAGE(origin), { width: 900, height: 900 });
  await o.page.waitForSelector("h1");
  return o;
}
const done = async (o) => { assert.deepEqual(o.errors, [], "no page errors or CSP violations"); await o.ctx.close(); };

test("asks the extension to scan on load, shows progress and a stop button", async () => {
  const o = await start();
  assert.deepEqual((await posted(o.page)).map((m) => m.t), ["ready"]);
  await send(o.page, { t: "scanning", folders: 2345, projects: 7, current: "~/Documents/work" });
  assert.match(await o.page.locator("[role=status]").first().innerText(), /Scanning… 2,345 folders · 7 projects so far/);
  assert.match(await o.page.locator(".path").first().innerText(), /~\/Documents\/work/);
  await o.page.locator("button", { hasText: "Stop scanning" }).click();
  assert.equal((await posted(o.page, "cancel")).length, 1);
  await done(o);
});

test("results: new projects, already in Dock, could not scan, and where it looked", async () => {
  const o = await start();
  await send(o.page, result({
    fresh: [fresh("never-added"), fresh("inner", { nestedIn: "Agentic AI" }), fresh("back-again", { removedEarlier: true }), fresh("linked", { viaSymlink: true })],
    already: [{ ...fresh("Agentic AI"), registeredName: "Agentic AI" }, { ...fresh("cli-coding-agent"), registeredName: "My CLI agent" }],
    unreadable: [{ path: "~/Private", reason: "Permission denied. Your account is not allowed to read this folder.", code: "EACCES", where: "folder" }],
    missingRoots: ["~/Old"],
  }));
  const text = await o.page.locator("body").innerText();
  assert.match(text, /New projects found\s*\(4\)/);
  assert.match(text, /Already in Dock\s*\(2\)/);
  assert.match(text, /Could not scan\s*\(2\)/);
  assert.match(text, /Where Dock looked\s*\(1\)/);
  assert.match(text, /Permission denied\. Your account is not allowed to read this folder\. \(EACCES\)/);
  assert.match(text, /does not exist/);
  assert.match(text, /inside Agentic AI/);
  assert.match(text, /you removed it before/);
  assert.match(text, /shortcut/);
  assert.match(text, /1,204 folders/);
  // Large scans must never select unseen projects by default.
  assert.equal(await o.page.locator("input[type=checkbox]:checked").count(), 0);
  assert.equal(await o.page.locator("button.primary").isDisabled(), true);
  // the already-added section is collapsed, the failures are open
  assert.equal(await o.page.locator("details", { hasText: "Already in Dock" }).evaluate((d) => d.open), false);
  assert.equal(await o.page.locator("details", { hasText: "Could not scan" }).evaluate((d) => d.open), true);
  await o.page.locator("summary", { hasText: "Already in Dock" }).click();
  assert.match(await o.page.locator("details", { hasText: "Already in Dock" }).innerText(), /My CLI agent[\s\S]*folder: cli-coding-agent/, "shows the Dock name and the folder name when they differ");
  await o.page.screenshot({ path: "/tmp/find-results.png" });
  await done(o);
});

test("select all, select none, add: sends only the ticked paths, then moves them to 'Already in Dock'", async () => {
  const o = await start();
  await send(o.page, result({ fresh: [fresh("a"), fresh("b"), fresh("inner", { nestedIn: "a" })] }));
  await o.page.locator("button", { hasText: "Select all" }).click();
  await o.page.locator("button", { hasText: "Select none" }).click();
  assert.equal(await o.page.locator("button.primary").isDisabled(), true);
  await o.page.locator('input[aria-label="Add b"]').check();
  assert.equal(await o.page.locator("button.primary").innerText(), "Add 1 selected");
  await o.page.locator("button", { hasText: "Select all" }).click();
  assert.equal(await o.page.locator("button.primary").innerText(), "Add 2 selected", "Select all leaves out nested projects");
  await o.page.locator('input[aria-label="Add inner"]').check();
  await clearPosted(o.page);
  await o.page.locator("button.primary").click();
  const [add] = await posted(o.page, "add");
  assert.deepEqual(add.paths.sort(), ["/home/u/a", "/home/u/b", "/home/u/inner"]);
  await send(o.page, { t: "added", paths: add.paths, message: "Added 3 projects to Dock." });
  const text = await o.page.locator("body").innerText();
  assert.match(text, /Added 3 projects to Dock\./);
  assert.match(text, /New projects found\s*\(0\)/);
  assert.match(text, /Already in Dock\s*\(3\)/);
  assert.match(text, /Dock found 3 projects and all of them are already in Dock/);
  await done(o);
});

test("nothing new, scan complete: says so plainly and does not claim more than it knows", async () => {
  const o = await start();
  await send(o.page, result({ already: [{ ...fresh("only"), registeredName: "only" }] }));
  const text = await o.page.locator("body").innerText();
  assert.match(text, /No new projects found/);
  assert.doesNotMatch(text, /scan was not complete/);
  assert.match(text, /Dock found 1 project and it is already in Dock/);
  assert.equal(await o.page.locator(".status.ok").count() >= 1, true);
  await done(o);
});

test("nothing new but the scan was incomplete: it says so, for every reason", async () => {
  for (const [over, re] of [
    [{ cancelled: true }, /You stopped the scan, so the results are incomplete/],
    [{ truncated: "time" }, /took too long and was stopped/],
    [{ truncated: "folders" }, /very large number of folders/],
    [{ truncated: "projects" }, /very large number of projects/],
    [{ unreadable: [{ path: "~/x", reason: "Permission denied.", code: "EACCES", where: "folder" }] }, /1 place could not be read/],
  ]) {
    const o = await start();
    await send(o.page, result(over));
    const text = await o.page.locator("body").innerText();
    assert.match(text, /No new projects were found, but the scan was not complete/, JSON.stringify(over));
    assert.match(text, re, JSON.stringify(over));
    assert.match(text, /Dock did not find any project folders/);
    assert.equal(await o.page.locator(".status.warn").count() >= 1, true);
    await done(o);
  }
});

test("rescan and 'Scan another folder' send the right requests; an error can be retried", async () => {
  const o = await start();
  await send(o.page, result());
  await clearPosted(o.page);
  await o.page.locator("button", { hasText: "Scan another folder…" }).click();
  assert.equal((await posted(o.page, "chooseFolder")).length, 1);
  await o.page.locator("button", { hasText: "Scan again" }).click();
  assert.equal((await posted(o.page, "scan")).length, 1);
  assert.match(await o.page.locator("body").innerText(), /Scanning…/, "goes straight back to the progress view");
  await send(o.page, { t: "error", message: "boom" });
  assert.match(await o.page.locator("[role=alert]").innerText(), /Something went wrong: boom/);
  assert.equal(await o.page.locator("button", { hasText: "Scan again" }).count(), 1, "a retry button is offered even with no earlier result");
  await done(o);
});

test("names and paths from the computer are text, never HTML", async () => {
  const evil = '<img src=x onerror="window.__pwned=1">';
  const o = await start();
  await send(o.page, result({ fresh: [fresh(evil, { display: evil, path: "/p/" + evil })], already: [{ ...fresh(evil), registeredName: evil, display: evil }], unreadable: [{ path: evil, reason: evil, where: "folder" }], scanned: [{ path: evil, why: evil }] }));
  await o.page.locator("summary", { hasText: "Already in Dock" }).click();
  await o.page.locator("summary", { hasText: "Where Dock looked" }).click();
  assert.equal(await o.page.evaluate(() => window.__pwned), undefined);
  assert.equal(await o.page.locator("img").count(), 0);
  assert.ok((await o.page.locator("body").innerText()).includes(evil));
  await done(o);
});

test("filters keep explicit choices visible for review, including on narrow screens", async () => {
  const o = await start();
  const p = o.page;
  await p.setViewportSize({width:370,height:760});
  const data = result({fresh:[fresh("Atlas"), fresh("Orbit", {kind:"Node.js",source:"package.json"}), fresh("Docs")]});
  await send(p, data);
  await p.getByLabel("Add Atlas").check();
  await p.getByLabel("Project type").selectOption("Node.js");
  assert.match(await p.locator("body").innerText(), /1 selected outside filter/);
  await p.getByRole("button", {name:"Select all top-level"}).click();
  await p.getByRole("button", {name:"Review selection"}).click();
  assert.equal(await p.locator('input[type="checkbox"]').count(),2);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await p.getByRole("button", {name:"Show all"}).click();
  await p.getByLabel("Search projects").fill("package.json");
  assert.equal(await p.locator('input[type="checkbox"]').count(),1);
  await send(p, data);
  await p.locator("button.primary").click();
  assert.deepEqual((await posted(p,"add"))[0].paths,["/home/u/Atlas","/home/u/Orbit"]);
  await done(o);
});
