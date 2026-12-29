import { test } from "node:test";
import * as assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as http from "node:http";
import { agentName, handoff, matchesProject, pauseFor } from "../core/workflows";
import { checkHealth, commandPorts, endpoints, listeningPorts } from "../core/services";
import { compareReports, parseReport, readReport } from "../core/evaluations";
import { changesSince, revision } from "../core/git";
import { fake, makeCtx, EventEmitter } from "./fake";
import { ProjectStore } from "../store";
import { Runtime } from "../runtime";
import { WorkContext } from "../workContext";

test("branch pauses survive reload and remain outside project exports", async () => {
  const ctx = makeCtx();
  const store = new ProjectStore(ctx);
  const main = { branch: "main", file: "src/ui.ts", line: 11, at: "a", step: "Paginate" };
  const other = { branch: "other", at: "b", step: "Test" };
  await store.savePause("id", main);
  await store.savePause("id", other);
  const reopened = new ProjectStore(ctx);
  assert.deepEqual(reopened.pauseFor("id", "main"), main);
  assert.equal(reopened.pauseFor("id", "new"), other);
  assert.equal(pauseFor([], "main"), undefined);
  assert.doesNotMatch(reopened.exportJson(), /Paginate/);
  assert.match(handoff("Site", main, "main", "abc", ["src/ui.ts"]), /Paginate[\s\S]*abc[\s\S]*src\/ui.ts:11/);
  await reopened.clearPause("id", main);
  assert.equal(reopened.pauseFor("id", "main"), other);
});

test("switcher combines status filters and next-step words", () => {
  assert.ok(matchesProject("@paused @dirty next", ["@paused", "@dirty"], ["Next task"]));
  for (const filter of ["@terminal", "@missing", "@unpushed"]) {
    assert.ok(!matchesProject(filter, [], [filter]));
    assert.ok(matchesProject(filter, [filter], []));
  }
});

test("Git reports committed and current changes separately", async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dock-repo-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    assert.equal(
      spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd }).status,
      0,
    );
  git("init", "-q");
  git("commit", "--allow-empty", "-qm", "first");
  const head = await revision(cwd);
  assert.ok(head);
  fs.writeFileSync(path.join(cwd, "saved"), "private body");
  git("add", "saved");
  git("commit", "-qm", "second");
  fs.writeFileSync(path.join(cwd, "draft"), "private body");
  const changes = await changesSince(cwd, head);
  assert.match(changes.committed!, /saved/);
  assert.match(changes.working!, /draft/);
  assert.doesNotMatch(changes.working!, /saved|private body/);
  await assert.rejects(changesSince(cwd, "--stat"));
});

test("evaluation results use unique IDs, compare common cases and isolate unmatched cases", () => {
  const base = parseReport(
    JSON.stringify({
      cases: [
        { id: "a", pass: false, latencyMs: 0 },
        { id: "b", pass: true, cost: 0 },
        { id: "old", pass: true, latencyMs: 10 },
      ],
    }),
    "A",
  );
  const next = parseReport(
    JSON.stringify({
      results: {
        results: [
          { testCase: { id: "b" }, success: false, response: { cost: 0.3, text: "private" } },
          { caseId: "a", gradingResult: { pass: true } },
          { id: "new", success: true },
        ],
      },
    }),
    "B",
  );
  const comparison = compareReports(base, next);
  assert.deepEqual(
    comparison.cases.map((c) => c.result),
    ["Recovery", "Regression", "Removed", "Added"],
  );
  assert.equal(comparison.base.latency, 5);
  assert.equal(comparison.base.cost, 0);
  assert.equal(comparison.next.cost, 0.3);
  assert.doesNotMatch(JSON.stringify(comparison), /private/);
  for (const text of [
    "{}",
    '[{"pass":true}]',
    '[{"id":"a","pass":1}]',
    '[{"id":"a","pass":false},{"id":"a","pass":true}]',
  ]) {
    assert.throws(() => parseReport(text, "bad"));
  }
  assert.throws(() => parseReport("private", "bad"), /Invalid JSON/);
});

test("oversize evaluation files are rejected before parsing", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dock-json-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, "data.json");
  fs.writeFileSync(file, "");
  fs.truncateSync(file, 10 * 1024 * 1024 + 1);
  await assert.rejects(readReport(file), /10 MB/);
});

test("health checks use loopback only, detect listeners, time out and never follow redirects", async (t) => {
  for (const bad of ["example.org", "0", "65536", "3000//remote", "8000/path?token=abc", "80/../x"])
    assert.throws(() => endpoints(bad));
  assert.deepEqual(commandPorts("PORT=3000 vite --port 4000 -p 5000"), [3000, 4000, 5000]);
  const paths: string[] = [];
  const server = http.createServer((req, res) => {
    paths.push(req.url!);
    if (req.url === "/timeout") return;
    if (req.url === "/redirect") res.writeHead(302, { Location: "/private" });
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
  });
  const { port } = server.address() as { port: number };
  if (process.platform === "linux" && fs.existsSync("/proc/net/tcp")) assert.ok((await listeningPorts()).includes(port));
  const [ok, redirect, slow] = endpoints([port + "/health", port + "/redirect", port + "/timeout"].join(", "));
  assert.equal((await checkHealth(ok)).ok, true);
  assert.equal((await checkHealth(redirect)).status, "HTTP 302");
  assert.equal((await checkHealth(slow, 100)).status, "Timed out");
  assert.deepEqual(paths, ["/health", "/redirect", "/timeout"]);
});

function runtimeFixture() {
  const start = new EventEmitter<any>(),
    end = new EventEmitter<any>(),
    close = new EventEmitter<any>();
  Object.assign(fake.window, {
    terminals: [],
    onDidOpenTerminal: () => ({}),
    onDidCloseTerminal: close.event,
    onDidStartTerminalShellExecution: start.event,
    onDidEndTerminalShellExecution: end.event,
  });
  fake.workspace.isTrusted = true;
  const ctx = { ...makeCtx(), workspaceState: makeCtx().globalState, subscriptions: [] };
  const store = new ProjectStore(ctx);
  const launched: string[] = [];
  const service = {
    runningCount: () => 0,
    projectOf: () => undefined,
    runInProject: async (_: unknown, c: string) => launched.push(c),
  };
  return { runtime: new Runtime(ctx, store, service as any), start, end, close, store, launched };
}

test("agent sessions track concurrent commands, completion and closure without prompts", () => {
  for (const name of ["claude", "codex", "gemini", "copilot", "opencode", "aider"])
    assert.equal(agentName(name + " test"), name);
  assert.equal(agentName("echo codex"), undefined);
  const { runtime, start, end, close } = runtimeFixture();
  const a = { commandLine: { value: "/bin/codex private" } },
    b = { commandLine: { value: "npx claude private" } };
  const terminal = {};
  start.fire({ terminal, execution: a, shellIntegration: {} });
  start.fire({ terminal: {}, execution: b, shellIntegration: {} });
  assert.deepEqual(
    runtime.snapshot().sessions.map((s) => s.status),
    ["Running", "Running"],
  );
  assert.doesNotMatch(JSON.stringify(runtime.snapshot()), /private/);
  end.fire({ execution: b, exitCode: 1 });
  close.fire(terminal);
  assert.deepEqual(
    runtime.snapshot().sessions.map((s) => s.status),
    ["Exit 1", "Closed"],
  );
  fake.workspace.isTrusted = false;
  start.fire({ terminal, execution: a, shellIntegration: {} });
  assert.equal(runtime.snapshot().sessions.length, 2);
});

test("Start Set requires trust and confirmation, skips invalid paths and flags duplicate ports", async (t) => {
  const { runtime, store, launched } = runtimeFixture();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "dock-set-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const { project } = await store.add(fake.Uri.file(folder));
  project.runCommands = ["test --port 38900", "other --port 38900", "outside"].map((command, i) => ({
    command,
    label: command,
    id: String(i),
    start: true,
    cwd: i === 2 ? "../" : undefined,
  }));
  const set = { name: "Pair", id: "a", projectIds: [project.id] };
  let confirm = false;
  fake.window.showQuickPick = (rows: any[]) => {
    if (rows[0].label === "Cancel") {
      assert.match(rows[0].detail, /Skipped: .*Check command/);
      return confirm ? rows[1] : undefined;
    }
    assert.equal(rows.filter((r) => r.task).length, 2);
    assert.equal(rows[1].picked, false);
    return [rows[0]];
  };
  await runtime.startSet(set);
  assert.deepEqual(launched, []);
  confirm = true;
  fake.workspace.isTrusted = false;
  await runtime.startSet(set);
  assert.deepEqual(launched, []);
  fake.workspace.isTrusted = true;
  await runtime.startSet(set);
  assert.deepEqual(launched, ["test --port 38900"]);
});

test("editing a next step from Overview preserves only the same branch's location", async () => {
  const ctx = { ...makeCtx(), subscriptions: [] };
  const store = new ProjectStore(ctx);
  const { project } = await store.add(fake.Uri.file(os.tmpdir()));
  await store.savePause(project.id, { step: "First", branch: "main", at: "a", file: "src/file.ts", line: 11 });
  let branch = "main";
  Object.assign(fake.workspace, {
    isTrusted: false,
    registerTextDocumentContentProvider: () => ({}),
    onDidCloseTextDocument: () => ({}),
  });
  Object.assign(fake.window, {
    activeTextEditor: undefined,
    showInputBox: async () => "Next",
    setStatusBarMessage: () => {},
  });
  const work = new WorkContext(store, { stateOf: () => ({ branch }) } as any, ctx);
  await work.pause(project);
  assert.equal(store.pauseFor(project.id, branch)?.line, 11);
  assert.equal(store.pauseFor(project.id, branch)?.step, "Next");
  branch = "other";
  await work.pause(project);
  assert.equal(store.pauseFor(project.id, branch)?.file, undefined);
});
