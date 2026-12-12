import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { activationCommand, detectEnv, detectKind, shellKindFor, suggestRunCommands } from "../core/detect";
import { webLinks } from "../core/remote";
import { parseProjectManager, projectManagerFiles } from "../core/importers";
import { workspaceFileContent } from "../core/sets";
import { templateFiles } from "../core/templates";
import { discoverProjects } from "../core/discovery";
import { mask, runSafetyCheck } from "../core/safety";
import { findHeavyFolders } from "../core/perf";
import { readBranch } from "../core/git";
import { inspectProject } from "../core/gitintel";
import { buildNotes, countNotes, noteDetails } from "../core/notes";
import { findCleanable } from "../core/cleanup";
import { gitignoreAppend } from "../core/safety";
import { gitignoreFor } from "../core/templates";
const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "dock-"));
const write = (root: string, rel: string, content = ""): void => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
};

test("detectKind uses marker files only, never library names", () => {
  const d = tmp();
  write(d, "requirements.txt", "torch==2.3.0\ntransformers\nscikit-learn\nlangchain-huggingface\n");
  const k = detectKind(d);
  assert.deepEqual(k, { label: "Python", source: "requirements.txt" });
  assert.equal(detectKind(tmp()), undefined);
});

test("detectKind reads direct package.json dependencies", () => {
  const d = tmp();
  write(d, "package.json", JSON.stringify({ dependencies: { next: "14", react: "18" } }));
  assert.deepEqual(detectKind(d), { label: "Node.js · Next.js", source: "package.json" });
  const e = tmp();
  write(e, "package.json", JSON.stringify({ name: "x" }));
  assert.equal(detectKind(e)?.label, "Node.js");
  const f = tmp();
  write(f, "Cargo.toml", "");
  assert.equal(detectKind(f)?.label, "Rust");
  const g = tmp();
  write(g, "requirements.txt", "django");
  write(g, "manage.py", "");
  assert.equal(detectKind(g)?.label, "Python · Django");
});

test("detectEnv finds venv, conda and poetry", () => {
  const a = tmp();
  write(a, ".venv/pyvenv.cfg", "home=/usr");
  assert.equal(detectEnv(a).kind, "venv");
  const b = tmp();
  write(b, "environment.yml", "name: vision-env\ndependencies:\n  - python=3.11\n");
  const e = detectEnv(b);
  assert.equal(e.kind, "conda");
  assert.equal(e.name, "vision-env");
  const c = tmp();
  write(c, "pyproject.toml", "[tool.poetry]\nname='x'\n");
  assert.equal(detectEnv(c).kind, "poetry");
  assert.equal(detectEnv(tmp()).kind, "none");
});

test("activationCommand per shell", () => {
  const d = tmp();
  write(d, ".venv/pyvenv.cfg", "");
  fs.mkdirSync(path.join(d, ".venv", "bin"));
  const env = detectEnv(d);
  assert.match(activationCommand(env, "posix") as string, /^source ".*\.venv\/bin\/activate"$/);
  assert.match(activationCommand(env, "powershell") as string, /Activate\.ps1/);
  assert.equal(activationCommand({ kind: "conda", name: "x" }, "posix"), "conda activate x");
  assert.equal(activationCommand({ kind: "none" }, "posix"), undefined);
  assert.equal(shellKindFor("C:\\Program Files\\PowerShell\\7\\pwsh.exe"), "powershell");
  assert.equal(shellKindFor("/bin/zsh"), "posix");
});

test("suggestRunCommands comes only from files that exist", () => {
  const d = tmp();
  write(d, "package.json", JSON.stringify({ scripts: { dev: "vite", build: "vite build", test: "vitest" } }));
  write(d, "pnpm-lock.yaml", "");
  write(d, "docker-compose.yml", "");
  write(d, "Makefile", "run:\n\techo hi\n");
  const s = suggestRunCommands(d).map((x) => x.command);
  assert.ok(s.includes("pnpm run dev") && s.includes("pnpm test") && s.includes("docker compose up") && s.includes("make run"), s.join("|"));
  assert.ok(!s.includes("cargo run"));
  const e = tmp();
  write(e, "Cargo.toml", "");
  assert.deepEqual(suggestRunCommands(e).map((x) => x.command), ["cargo run", "cargo test"]);
  assert.deepEqual(suggestRunCommands(tmp()), []);
});

test("discoverProjects (quiet scan) skips dependency folders and leaves out nested projects", async () => {
  const root = tmp();
  write(root, "alpha/package.json", "{}");
  write(root, "alpha/src/inner/package.json", "{}");
  write(root, "group/beta/pyproject.toml", "");
  write(root, "node_modules/gamma/package.json", "{}");
  const found = (await discoverProjects([root], 3)).map((p) => path.relative(root, p)).sort();
  assert.deepEqual(found, ["alpha", path.join("group", "beta")]);
});

test("secrets are masked without revealing any characters of the value", () => {
  assert.equal(mask("hf_abcdefghijklmnopqrstuvwxyz123456"), "(35 characters, hidden)");
  assert.ok(!mask("hf_abcdefghijklmnopqrstuvwxyz123456").includes("hf_a"));
});

test("safety check in a git repo finds env file, secret and big model", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, ".env", "HF_TOKEN=hf_" + "a".repeat(34) + "\n");
  write(d, "train.py", `key = "sk-${"x".repeat(40)}"\n`);
  write(d, "model.pt", "0".repeat(2 * 1024 * 1024));
  write(d, "ok.py", "print('hi')\n");
  const { findings, usedGit } = await runSafetyCheck(d, { largeMB: 50 });
  assert.equal(usedGit, true);
  const titles = findings.map((f) => f.title);
  assert.ok(titles.includes("Sensitive file is not ignored"), titles.join("|"));
  assert.ok(titles.includes("OpenAI API key written in code"), titles.join("|"));
  assert.ok(titles.includes("Hugging Face token written in code"), titles.join("|"));
  assert.ok(titles.includes("Model or data file would be saved in git"));
  // masked: no full secret in any detail
  assert.ok(findings.every((f) => !f.detail.includes("x".repeat(40))));
});

test("safety check respects .gitignore", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, ".gitignore", ".env\n*.pt\n");
  write(d, ".env", "HF_TOKEN=hf_" + "a".repeat(34) + "\n");
  write(d, "model.pt", "0".repeat(2 * 1024 * 1024));
  const { findings } = await runSafetyCheck(d, { largeMB: 50 });
  assert.equal(findings.filter((f) => f.severity !== "info").length, 0, JSON.stringify(findings));
});

test("findHeavyFolders flags big data folders", async () => {
  const d = tmp();
  for (let i = 0; i < 250; i++) write(d, `data/f${i}.txt`, "x");
  write(d, "src/main.py", "");
  write(d, "small/a.txt", "");
  const heavy = await findHeavyFolders(d);
  assert.deepEqual(heavy.map((h) => h.rel), ["data"]);
});

test("readBranch reads HEAD", () => {
  const d = tmp();
  execFileSync("git", ["init", "-q", "-b", "feature/x"], { cwd: d });
  assert.equal(readBranch(d), "feature/x");
});

test("webLinks: github, gitlab, bitbucket, azure and token removal", () => {
  const gh = webLinks("git@github.com:owner/repo.git");
  assert.equal(gh?.repo, "https://github.com/owner/repo");
  assert.equal(gh?.pulls, "https://github.com/owner/repo/pulls");
  assert.equal(gh?.ci, "https://github.com/owner/repo/actions");
  const tok = webLinks("https://user:ghp_secret123@github.com/owner/repo.git");
  assert.equal(tok?.repo, "https://github.com/owner/repo");
  assert.ok(!JSON.stringify(tok).includes("secret123"));
  assert.equal(webLinks("ssh://git@gitlab.com/group/sub/repo.git")?.pulls, "https://gitlab.com/group/sub/repo/-/merge_requests");
  assert.equal(webLinks("git@bitbucket.org:team/repo.git")?.ci, "https://bitbucket.org/team/repo/pipelines");
  assert.equal(webLinks("https://dev.azure.com/org/proj/_git/repo")?.repo, "https://dev.azure.com/org/proj/_git/repo");
  assert.equal(webLinks("git@ssh.dev.azure.com:v3/org/proj/repo")?.repo, "https://dev.azure.com/org/proj/_git/repo");
  assert.equal(webLinks("git@git.example.com:team/app.git")?.host, "other");
  assert.equal(webLinks("not a url"), undefined);
});

test("importers: Project Manager list and file locations", () => {
  const json = JSON.stringify([
    { name: "A", rootPath: "$home/code/a", enabled: true },
    { name: "B", rootPath: "/work/b" },
    { name: "Off", rootPath: "/work/off", enabled: false },
    { rootPath: "~/c" },
    { name: "Bad" },
  ]);
  const out = parseProjectManager(json, "/home/me");
  assert.deepEqual(out.map((o) => o.path), ["/home/me/code/a", "/work/b", "/home/me/c"]);
  assert.equal(out[2].name, "c");
  assert.deepEqual(parseProjectManager("not json"), []);
  const files = projectManagerFiles("linux", "/home/me");
  assert.ok(files[0].endsWith("/.config/Code/User/globalStorage/alefragnani.project-manager/projects.json"));
  assert.ok(projectManagerFiles("darwin", "/Users/me")[0].includes("Library/Application Support/Code"));
  assert.ok(projectManagerFiles("win32", "C:\\Users\\me", "C:\\AppData")[0].includes("AppData"));
});

test("sets and templates", () => {
  const ws = JSON.parse(workspaceFileContent([{ path: "/a", name: "a" }, { path: "/b" }]));
  assert.deepEqual(ws.folders, [{ path: "/a", name: "a" }, { path: "/b" }]);
  assert.deepEqual(Object.keys(templateFiles("empty", "x")), []);
  const node = templateFiles("node", "My App");
  assert.equal(JSON.parse(node["package.json"]).name, "my-app");
  assert.ok(node[".gitignore"].includes(".env"));
  assert.ok(templateFiles("python", "p")["requirements.txt"] !== undefined);
});

test("safety messages are plain and point at a file and line", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, "app/config.py", "a = 1\nGROQ = \"gsk_" + "b".repeat(30) + "\"\n");
  const { findings } = await runSafetyCheck(d, { largeMB: 50 });
  const f = findings.find((x) => x.title === "Groq API key written in code");
  assert.ok(f);
  assert.equal(f?.file, "app/config.py");
  assert.equal(f?.line, 2);
  assert.ok(!/possible/i.test(f?.title ?? ""));
  assert.ok(f?.detail.includes("environment variable"));
});

test("git inspection: .env and node_modules in a git project, then fixed by .gitignore", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, ".env", "A=1\n");
  write(d, ".env.example", "A=\n");
  write(d, "node_modules/x/index.js", "");
  write(d, "package.json", "{}");
  let r = await inspectProject(d);
  assert.deepEqual(r.issues.map((i) => i.id), ["secret-exposed|.env", "generated-exposed|deps"]);
  write(d, ".gitignore", ".env\nnode_modules/\n");
  r = await inspectProject(d);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.protectedFiles, [".env"]);
  const plain = tmp();
  write(plain, ".env", "A=1\n");
  assert.equal((await inspectProject(plain)).state, "not-repo");
  assert.deepEqual((await inspectProject(plain)).issues, []); // no git, so nothing can be uploaded by git
});

test("notes: plain-English problems, info and a looks-good line", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, ".env", "GROQ_API_KEY=gsk_" + "a".repeat(30) + "\n");
  write(d, "node_modules/x/index.js", "");
  const intel = await inspectProject(d);
  const project = { id: "p1", name: "Gen AI" };
  const deep = [
    { severity: "high" as const, title: "Groq API key written in code", detail: "Move it.", file: "a.py", line: 12 },
    { severity: "high" as const, title: "Sensitive file is not ignored", detail: "dup", file: ".env", fix: "gitignore-fix" as const, source: "intel" as const },
    { severity: "medium" as const, title: "Large file would be saved in git", detail: "Big.", file: "big.bin" },
  ];
  const notes = buildNotes({ project, git: { dirty: true, ahead: 2, behind: 1 }, intel, deep });
  assert.deepEqual(notes.map((n) => n.title), [
    "Sensitive file is not ignored",
    "Dependency folders are not ignored",
    "Groq API key written in code",
    "Large file would be saved in git",
    "Changes not saved in git",
    "2 commits not pushed",
    "1 new commit is waiting online",
  ]);
  assert.ok(!notes.some((n) => n.title === "No .gitignore file"), "a missing .gitignore is never reported on its own");
  assert.deepEqual(countNotes(notes), { problems: 3, info: 4 });
  const env = notes[0];
  assert.equal(env.fix, "gitignore");
  assert.equal(env.severity, "high");
  assert.equal(env.file, ".env");
  assert.equal(env.go, "file");
  assert.ok(env.issue && env.issue.fix);
  const key = notes[2];
  assert.equal(key.line, 12);
  assert.ok(key.detail.startsWith("a.py (line 12)."));
  assert.equal(new Set(notes.map((n) => n.id)).size, notes.length);
  assert.ok(!JSON.stringify(notes).includes("a".repeat(30)), "no secret value in any note");
});

test("noteDetails: project, file, severity, problem, recommended action and steps", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, ".env", "DB_PASSWORD=hunter2hunter2\n");
  execFileSync("git", ["add", ".env"], { cwd: d });
  const notes = buildNotes({ project: { id: "p1", name: "Agentic AI" }, intel: await inspectProject(d) });
  const text = noteDetails(notes[0]);
  assert.match(text, /^Project: Agentic AI\nFile: \.env\nSeverity: Critical\n/);
  assert.match(text, /Problem: .*already tracked by git/);
  assert.match(text, /Recommended action: .*git rm --cached -- \.env/);
  assert.match(text, /\nSteps:\n1\. /);
  assert.ok(!text.includes("hunter2"));
});

test("notes: a healthy project says what is good, a missing one says to find it", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, ".gitignore", ".env\n");
  write(d, ".env", "A=1\n");
  const good = buildNotes({
    project: { id: "p2", name: "learn" },
    git: { dirty: false, ahead: 0, behind: 0 },
    intel: await inspectProject(d),
    deep: [],
  });
  assert.equal(good.length, 1);
  assert.equal(good[0].level, "ok");
  assert.equal(good[0].detail, ".env is protected by .gitignore, no keys found in your code, everything is saved and pushed.");
  const gone = buildNotes({ project: { id: "p3", name: "old", missing: true }, git: { dirty: true, ahead: 0, behind: 0 } });
  assert.equal(gone.length, 1);
  assert.equal(gone[0].fix, "relink");
  assert.equal(gone[0].go, "relink");
  assert.deepEqual(buildNotes({ project: { id: "p4", name: "bare" } }), []);
  // THE BUG: a repository with no .gitignore and nothing worth ignoring produces no notes at all
  const clean = tmp();
  execFileSync("git", ["init", "-q"], { cwd: clean });
  write(clean, "main.py", "print(1)\n");
  assert.deepEqual(buildNotes({ project: { id: "p5", name: "clean" }, intel: await inspectProject(clean) }), []);
});

test("gitignore helpers add only what is missing", () => {
  assert.equal(gitignoreAppend("", ["node_modules/"]), "# Added by Dock\nnode_modules/\n");
  assert.equal(gitignoreAppend("dist/\n", ["node_modules/", "dist/"]), "dist/\n\n# Added by Dock\nnode_modules/\n");
  assert.equal(gitignoreAppend("node_modules/\n", ["node_modules/"]), "node_modules/\n");
  assert.equal(gitignoreAppend("a", [".venv/"]), "a\n\n# Added by Dock\n.venv/\n");
  assert.ok(gitignoreFor("Node.js · React").includes("node_modules/"));
  assert.ok(gitignoreFor("Python").includes("__pycache__/"));
  assert.ok(gitignoreFor(undefined).includes(".env"));
});

test("cleanup finds rebuildable folders and never source files", async () => {
  const d = tmp();
  execFileSync("git", ["init", "-q"], { cwd: d });
  write(d, "package.json", "{}");
  write(d, "src/app.js", "keep");
  write(d, "node_modules/a/i.js", "x".repeat(5000));
  write(d, ".venv/pyvenv.cfg", "home=/x");
  write(d, ".venv/lib/x.py", "y");
  write(d, "dist/out.js", "z");          // not ignored by git: must NOT be listed
  write(d, "build/out.js", "z");
  write(d, ".gitignore", "build/\n");   // ignored: safe to list
  write(d, "packages/web/node_modules/p/i.js", "q");
  write(d, "venv/readme.txt", "not a venv");
  const found = (await findCleanable(d)).map((c) => c.rel).sort();
  assert.deepEqual(found, [".venv", "build", "node_modules", "packages/web/node_modules"]);
  assert.ok(!found.includes("src") && !found.includes("dist") && !found.includes("venv"));
});
