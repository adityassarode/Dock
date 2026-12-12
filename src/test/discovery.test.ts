import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { buildScanRoots, classifyProject, compareWithRegistered, discoverProjects, scanForProjects } from "../core/discovery";
import { canonicalPath, pathKey } from "../core/paths";

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "dock-disc-"));
const mk = (root: string, rel: string, files: string[] = []): string => {
  const dir = path.join(root, rel);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, f), "");
  return dir;
};
const names = (r: { projects: Array<{ name: string }> }): string[] => r.projects.map((p) => p.name).sort();
const rootOf = (p: string, depth = 3) => [{ path: p, depth, why: "test" }];

test("classifyProject: real indicators for every language, never a lone .gitignore", () => {
  const cases: Array<[string[], string | undefined]> = [
    [["pyproject.toml"], "Python"], [["package.json"], "Node.js"], [["Cargo.toml"], "Rust"], [["go.mod"], "Go"],
    [["pom.xml"], "Java"], [["build.gradle.kts"], "Java / Kotlin"], [["App.sln"], ".NET"], [["App.csproj"], ".NET"],
    [["CMakeLists.txt"], "C / C++"], [["Gemfile"], "Ruby"], [["requirements.txt", "main.py"], "Python"], [["manage.py", "requirements.txt"], "Python · Django"],
    [["Makefile"], "Make"], [[".git"], "Git repository"],
    [[".gitignore"], undefined], [[".gitignore", "README.md", "LICENSE"], undefined], [["notes.txt", "photo.png"], undefined], [["Program.csproj.bak"], undefined],
  ];
  for (const [files, expected] of cases) assert.equal(classifyProject(files)?.kind, expected, files.join(","));
  assert.equal(classifyProject(["package.json", ".git"])?.source, "package.json", "a language manifest beats .git");
});

test("scan: finds projects of different types and ignores plain folders", async () => {
  const root = tmp();
  mk(root, "py", ["pyproject.toml"]); mk(root, "web", ["package.json"]); mk(root, "rs", ["Cargo.toml"]);
  mk(root, "docs", ["README.md"]); mk(root, "only-ignore", [".gitignore"]); mk(root, "dotnet", ["Thing.sln"]);
  const r = await scanForProjects(rootOf(root));
  assert.deepEqual(names(r), ["dotnet", "py", "rs", "web"]);
  assert.equal(r.unreadable.length, 0);
  assert.equal(r.truncated, undefined);
  assert.ok(r.foldersVisited >= 7);
});

test("scan: skips hidden, dependency and cache folders", async () => {
  const root = tmp();
  mk(root, "app/node_modules/pkg", ["package.json"]); mk(root, ".hidden/p", ["package.json"]); mk(root, "app", ["package.json"]);
  mk(root, "venv/lib", ["pyproject.toml"]); mk(root, "x/__pycache__/y", ["setup.py"]);
  assert.deepEqual(names(await scanForProjects(rootOf(root))), ["app"]);
});

test("scan: nested projects are found. The old walker stopped at the first project and never saw them", async () => {
  const root = tmp();
  mk(root, "Agentic AI", [".git"]);
  mk(root, "Agentic AI/learn", ["requirements.txt", "main.py"]);
  mk(root, "Agentic AI/python-ai-agent", ["pyproject.toml"]);
  const r = await scanForProjects(rootOf(root));
  assert.deepEqual(names(r), ["Agentic AI", "learn", "python-ai-agent"]);
  const learn = r.projects.find((p) => p.name === "learn");
  assert.equal(learn?.nestedIn, canonicalPath(path.join(root, "Agentic AI")));
  assert.equal(r.projects.find((p) => p.name === "Agentic AI")?.nestedIn, undefined);
  // the quiet background scan does not flood Dock with nested ones
  assert.deepEqual((await discoverProjects([root])).map((p) => path.basename(p)), ["Agentic AI"]);
});

test("scan: a root that is itself a project is a container, not a result", async () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  mk(root, "child", ["go.mod"]);
  assert.deepEqual(names(await scanForProjects(rootOf(root))), ["child"]);
});

test("scan: depth is respected", async () => {
  const root = tmp();
  mk(root, "a/b/c/deep", ["package.json"]); mk(root, "a/shallow", ["package.json"]);
  assert.deepEqual(names(await scanForProjects(rootOf(root, 2))), ["shallow"]);
  assert.deepEqual(names(await scanForProjects(rootOf(root, 4))), ["deep", "shallow"]);
});

test("scan: symbolic links are followed once and give one result", async (t) => {
  const root = tmp();
  const real = mk(root, "real/proj", ["package.json"]);
  try { fs.symlinkSync(real, path.join(root, "alias"), "dir"); } catch { t.skip("no symlink permission"); return; }
  const r = await scanForProjects(rootOf(root));
  assert.equal(r.projects.length, 1, "alias and real folder are one project");
  assert.equal(r.projects[0].path, canonicalPath(real));
  // a symlinked project that lives only outside the root is still found
  const elsewhere = mk(tmp(), "ext", ["Cargo.toml"]);
  const root2 = tmp();
  fs.symlinkSync(elsewhere, path.join(root2, "linked"), "dir");
  const r2 = await scanForProjects(rootOf(root2));
  assert.equal(r2.projects.length, 1);
  assert.equal(r2.projects[0].viaSymlink, true);
  assert.equal(r2.projects[0].path, canonicalPath(elsewhere));
});

test("scan: a symbolic link loop does not hang and a broken link is not an error", async (t) => {
  const root = tmp();
  mk(root, "a", ["package.json"]);
  try {
    fs.symlinkSync(root, path.join(root, "a", "loop"), "dir");
    fs.symlinkSync(path.join(root, "nowhere"), path.join(root, "broken"), "dir");
  } catch { t.skip("no symlink permission"); return; }
  const r = await scanForProjects(rootOf(root, 6));
  assert.deepEqual(names(r), ["a"]);
  assert.equal(r.unreadable.length, 0);
});

test("scan: unreadable folders are reported with the real reason, never swallowed", async (t) => {
  if (process.platform === "win32" || (process.getuid && process.getuid() === 0)) { t.skip("needs a non-root POSIX user"); return; }
  const root = tmp();
  mk(root, "ok", ["package.json"]);
  const locked = mk(root, "locked");
  fs.chmodSync(locked, 0o000);
  try {
    const r = await scanForProjects(rootOf(root));
    assert.deepEqual(names(r), ["ok"]);
    assert.equal(r.unreadable.length, 1);
    assert.equal(r.unreadable[0].path, locked);
    assert.equal(r.unreadable[0].code, "EACCES");
    assert.match(r.unreadable[0].reason, /Permission denied/);
    assert.equal(r.unreadable[0].where, "folder");
  } finally {
    fs.chmodSync(locked, 0o755);
  }
});

test("scan: missing roots are listed, and a root that is a file is not scanned", async () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, "afile"), "x");
  const r = await scanForProjects([{ path: path.join(root, "gone"), depth: 2, why: "" }, { path: path.join(root, "afile"), depth: 2, why: "" }, { path: root, depth: 1, why: "" }]);
  assert.equal(r.missingRoots.length, 2);
  assert.deepEqual(r.scannedRoots, [root]);
});

test("scan: stops at the limits and says so. The result is marked incomplete", async () => {
  const root = tmp();
  for (let i = 0; i < 12; i++) mk(root, `p${i}`, ["package.json"]);
  const r = await scanForProjects(rootOf(root), { maxProjects: 5 });
  assert.equal(r.truncated, "projects");
  assert.equal(r.projects.length, 5);
  const f = await scanForProjects(rootOf(root), { maxFolders: 4 });
  assert.equal(f.truncated, "folders");
  const ctl = { aborted: false };
  const c = await scanForProjects(rootOf(root), { signal: ctl, onProgress: () => undefined });
  assert.equal(c.cancelled, false);
  ctl.aborted = true;
  assert.equal((await scanForProjects(rootOf(root), { signal: ctl })).cancelled, true);
});

test("scan: two roots that overlap give each project once, and the deeper root wins", async () => {
  const root = tmp();
  mk(root, "a/b/c", ["package.json"]);
  const r = await scanForProjects([{ path: root, depth: 1, why: "" }, { path: path.join(root, "a"), depth: 3, why: "" }, { path: root, depth: 4, why: "" }]);
  assert.deepEqual(names(r), ["c"]);
});

test("compare: the same folder written in different ways is one project", () => {
  const root = tmp();
  const proj = mk(root, "My Project", ["package.json"]);
  const found = [{ path: canonicalPath(proj), shownPath: proj, name: "My Project", kind: "Node.js", source: "package.json", viaSymlink: false, root }];
  for (const spelling of [proj, proj + path.sep, path.join(proj, "..", "My Project"), path.join(root, ".", "My Project", ".")]) {
    const c = compareWithRegistered(found, [{ id: "1", name: "renamed in Dock", path: spelling }]);
    assert.equal(c.already.length, 1, spelling);
    assert.equal(c.fresh.length, 0, spelling);
    assert.equal(c.already[0].registered.name, "renamed in Dock", "different names, identical location");
  }
  assert.equal(pathKey(proj), pathKey(proj + "/"));
});

test("compare: a symbolic link to a registered folder counts as already added", (t) => {
  const root = tmp();
  const proj = mk(root, "real", ["package.json"]);
  try { fs.symlinkSync(proj, path.join(root, "link"), "dir"); } catch { t.skip("no symlink permission"); return; }
  const found = [{ path: canonicalPath(proj), shownPath: proj, name: "real", kind: "Node.js", source: "package.json", viaSymlink: false, root }];
  assert.equal(compareWithRegistered(found, [{ id: "1", name: "x", path: path.join(root, "link") }]).already.length, 1);
});

test("compare: new, already added, removed earlier and nested are told apart", () => {
  const root = tmp();
  const a = mk(root, "a", ["package.json"]); const b = mk(root, "b", ["go.mod"]); const c = mk(root, "a/inner", ["Cargo.toml"]); const d = mk(root, "d", ["Gemfile"]);
  const f = (p: string) => ({ path: canonicalPath(p), shownPath: p, name: path.basename(p), kind: "x", source: "y", viaSymlink: false, root });
  const out = compareWithRegistered([f(a), f(b), f(c), f(d), f(b)], [{ id: "1", name: "A", path: a }], [d]);
  assert.deepEqual(out.already.map((x) => x.name), ["a"]);
  assert.deepEqual(out.fresh.map((x) => x.name), ["b", "inner", "d"], "b is listed once even when found twice");
  assert.equal(out.fresh.find((x) => x.name === "inner")?.insideRegistered, "A");
  assert.equal(out.fresh.find((x) => x.name === "d")?.removedEarlier, true);
  assert.equal(out.fresh.find((x) => x.name === "b")?.insideRegistered, undefined);
});

test("THE BUG: projects outside the old fixed folder list are found and reported as new", async () => {
  // A person keeps projects in ~/Notes/work (not in the old list). One is already in Dock.
  const home = tmp();
  const added = mk(home, "Agentic AI", [".git"]);
  const other = mk(home, "Notes/work/never-added", ["pyproject.toml"]);
  const roots = buildScanRoots({ home, watched: [], dockLocations: [], registered: [added], depth: 3, exists: (p) => fs.existsSync(p) });
  assert.ok(roots.length > 0, "home and the parent of a registered project are scanned");
  const res = await scanForProjects(roots.map((r) => ({ ...r, depth: Math.max(r.depth, 3) })));
  const cmp = compareWithRegistered(res.projects, [{ id: "1", name: "Agentic AI", path: added }]);
  assert.deepEqual(cmp.already.map((p) => p.name), ["Agentic AI"]);
  assert.ok(cmp.fresh.some((p) => p.name === "never-added"), "a project that was never added is not hidden");
  assert.equal(res.truncated, undefined);
  assert.ok(fs.existsSync(other));
});

test("buildScanRoots: merges sources, keeps the deepest depth, never scans a whole drive, skips missing", () => {
  const home = tmp();
  const proj = mk(home, "code/app", ["package.json"]);
  const watched = mk(home, "watched");
  const roots = buildScanRoots({ home, watched: [watched, watched + path.sep], dockLocations: [path.join(home, "Documents", "Dock")], registered: [proj, path.parse(home).root], depth: 3 });
  const keys = roots.map((r) => pathKey(r.path));
  assert.equal(new Set(keys).size, keys.length, "no duplicates");
  assert.ok(keys.includes(pathKey(watched)));
  assert.ok(!roots.some((r) => path.dirname(r.path) === r.path), "never a drive root");
  assert.ok(!keys.includes(pathKey(path.join(home, "Documents", "Dock"))), "missing folders are dropped");
  assert.equal(roots.find((r) => pathKey(r.path) === pathKey(path.join(home, "code")))?.why, "Next to a project already in Dock");
  assert.equal(roots.find((r) => pathKey(r.path) === pathKey(home))?.depth, 1, "the home folder is only scanned one level deep");
});
