import { test } from "node:test";
import * as assert from "node:assert/strict";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { appendToGitignore, applyGitignoreFix, classifyGeneratedDir, classifySensitive, inspectProject, isTemplateName, quoteForShell, untrackCommand } from "../core/gitintel";
import { describeSecret, scanEnvText, scanKnownSecrets, SECRET_RULES } from "../core/secrets";

// Hermetic git: no user or system configuration can change the results.
const emptyCfg = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dock-gitcfg-")), "gitconfig");
fs.writeFileSync(emptyCfg, "");
process.env.GIT_CONFIG_GLOBAL = emptyCfg;
process.env.GIT_CONFIG_NOSYSTEM = "1";
for (const [k, v] of Object.entries({ GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" })) process.env[k] = v;

let hasGit = true;
try { execFileSync("git", ["--version"], { stdio: "ignore" }); } catch { hasGit = false; }
const gtest = (name: string, fn: () => Promise<void>): void => { test(name, { skip: !hasGit && "git is not installed" }, fn); };

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const repo = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "dock-git-")); git(d, "init", "-q", "."); return d; };
const put = (root: string, rel: string, text = "x\n"): void => { const f = path.join(root, ...rel.split("/")); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const kinds = (r: { issues: Array<{ id: string }> }): string[] => r.issues.map((i) => i.id);

// A fake key built at run time, so this file never contains something that looks like a real key.
const FAKE_GROQ = "gsk_" + "Ab3dE5gH7jK9mN1pQ3rS5tU7";
const ENV_WITH_KEY = `GROQ_API_KEY=${FAKE_GROQ}\nDEBUG=true\nDB_PASSWORD=hunter2hunter2\n`;

test("classifySensitive and templates", () => {
  const sens = [".env", ".env.local", ".env.production", "prod.env", "sub/.env", "id_rsa", "deploy.p12", "server.key", "sa/service-account.json", ".npmrc", ".aws/credentials", "terraform.tfstate", "secrets.yml"];
  for (const f of sens) assert.ok(classifySensitive(f), f);
  const not = ["requirements.txt", "pyproject.toml", "package-lock.json", "README.md", "main.py", "poetry.lock", "environment.yml", "src/env.ts", "id_rsa.pub", "cert.crt", ".gitignore", "Cargo.lock"];
  for (const f of not) assert.equal(classifySensitive(f), undefined, f);
  for (const f of [".env.example", ".env.sample", ".env.template", ".env.local.example", "example.env", ".env.dist"]) assert.ok(isTemplateName(f), f);
  for (const f of [".env", ".env.production", "distribution.pem", "examples.env"]) assert.equal(isTemplateName(f), false, f);
});

test("classifyGeneratedDir: depends on the project, never on lock files or manifests", () => {
  const names = new Set(["package.json"]);
  assert.equal(classifyGeneratedDir("node_modules", "/x", names)?.group, "deps");
  assert.equal(classifyGeneratedDir("__pycache__", "/x", names)?.group, "caches");
  assert.equal(classifyGeneratedDir("dist", "/x", names)?.group, "builds");
  assert.equal(classifyGeneratedDir("target", "/x", names), undefined, "target only means build output for Rust/Maven");
  assert.equal(classifyGeneratedDir("target", "/x", new Set(["Cargo.toml"]))?.group, "builds");
  assert.equal(classifyGeneratedDir("bin", "/x", names), undefined);
  assert.equal(classifyGeneratedDir("bin", "/x", new Set(["App.csproj"]))?.group, "builds");
  assert.equal(classifyGeneratedDir("env", "/definitely/missing", names), undefined, "env is only a venv if it has pyvenv.cfg");
  for (const keep of ["requirements.txt", "pyproject.toml", "package-lock.json", "yarn.lock", "poetry.lock", "src", "docs", "tests"]) assert.equal(classifyGeneratedDir(keep, "/x", names), undefined, keep);
});

gtest("THE BUG: a repository with no .gitignore and nothing to ignore gets NO warning", async () => {
  const d = repo();
  put(d, "main.py", "print(1)\n"); put(d, "requirements.txt", "requests\n"); put(d, "README.md");
  const r = await inspectProject(d);
  assert.equal(r.state, "ok");
  assert.deepEqual(r.issues, [], "no .gitignore is not a problem by itself");
  assert.deepEqual(r.protectedFiles, []);
});

gtest("not a repository: no Git warnings at all", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dock-nogit-"));
  put(d, ".env", ENV_WITH_KEY); put(d, "node_modules/x/a.js");
  const r = await inspectProject(d);
  assert.equal(r.state, "not-repo");
  assert.deepEqual(r.issues, []);
});

gtest("a missing folder does not throw", async () => {
  const r = await inspectProject(path.join(os.tmpdir(), "dock-definitely-missing-" + Date.now()));
  assert.equal(r.state, "not-repo");
});

gtest(".env not ignored and holding a key: high. The secret value appears nowhere in the result", async () => {
  const d = repo();
  put(d, ".env", ENV_WITH_KEY);
  const r = await inspectProject(d);
  assert.equal(r.issues.length, 1);
  const i = r.issues[0];
  assert.equal(i.kind, "secret-exposed");
  assert.equal(i.severity, "high");
  assert.deepEqual(i.files, [".env"]);
  assert.ok(i.fix && i.fix.patterns.includes(".env"));
  const everything = JSON.stringify(i);
  assert.ok(!everything.includes(FAKE_GROQ), "the key never appears");
  assert.ok(!everything.includes("hunter2"), "the password never appears");
  assert.match(i.problem, /GROQ_API_KEY/, "setting NAMES are fine and help the person");
});

gtest(".env not ignored with no credentials inside: medium", async () => {
  const d = repo();
  put(d, ".env", "DEBUG=true\nPORT=3000\n");
  assert.equal((await inspectProject(d)).issues[0].severity, "medium");
});

gtest(".env ignored: no warning, and it is listed as protected", async () => {
  const d = repo();
  put(d, ".env", ENV_WITH_KEY); put(d, ".gitignore", ".env\n");
  const r = await inspectProject(d);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.protectedFiles, [".env"]);
});

gtest(".env already tracked: critical with real credentials, with safe untrack steps and no history rewrite", async () => {
  const d = repo();
  put(d, ".env", ENV_WITH_KEY); git(d, "add", ".env"); git(d, "commit", "-q", "-m", "oops");
  const i = (await inspectProject(d)).issues[0];
  assert.equal(i.kind, "secret-tracked");
  assert.equal(i.severity, "critical");
  assert.deepEqual(i.untrack, ["git rm --cached -- .env"]);
  assert.ok(i.steps.some((s) => /rotate|make new|replace/i.test(s) || /exposed/.test(s)), "tells the person to replace the credentials");
  assert.ok(i.steps.some((s) => /never does/i.test(s)), "history rewriting is mentioned as something Dock will not do");
  assert.ok(!JSON.stringify(i).includes(FAKE_GROQ));
});

gtest(".env tracked AND matched by a rule: says the rule does nothing for tracked files", async () => {
  const d = repo();
  put(d, ".env", "DEBUG=true\n"); git(d, "add", ".env"); git(d, "commit", "-q", "-m", "x"); put(d, ".gitignore", ".env\n");
  const i = (await inspectProject(d)).issues[0];
  assert.equal(i.kind, "secret-tracked");
  assert.equal(i.severity, "high");
  assert.match(i.problem, /already matches it, but ignore rules do not apply to files git already tracks/);
});

gtest("template files: .env.example with placeholders is fine, with a real-looking key is a medium warning", async () => {
  const d = repo();
  put(d, ".env.example", "GROQ_API_KEY=your_key_here\nDB_PASSWORD=changeme\nURL=https://user:${PASS}@host/db\n");
  assert.deepEqual((await inspectProject(d)).issues, []);
  put(d, ".env.sample", `GROQ_API_KEY=${FAKE_GROQ}\n`);
  const r = await inspectProject(d);
  assert.equal(r.issues.length, 1);
  assert.equal(r.issues[0].kind, "secret-in-template");
  assert.equal(r.issues[0].severity, "medium");
  assert.deepEqual(r.issues[0].files, [".env.sample"]);
});

gtest("negation rules: a later !.env switches ignoring back off, and the message names the rule", async () => {
  const d = repo();
  put(d, ".env", "A_TOKEN=abcdef123456\n"); put(d, ".gitignore", ".env*\n!.env\n");
  const i = (await inspectProject(d)).issues[0];
  assert.equal(i.kind, "secret-exposed");
  assert.match(i.problem, /\.gitignore line 2: !\.env/);
  assert.equal(i.rule, ".gitignore:2:!.env");
});

gtest("nested .gitignore files are honoured by git itself", async () => {
  const d = repo();
  put(d, "sub/.gitignore", ".env\n"); put(d, "sub/.env", ENV_WITH_KEY); put(d, ".env", ENV_WITH_KEY);
  const r = await inspectProject(d);
  assert.deepEqual(r.protectedFiles, ["sub/.env"]);
  assert.deepEqual(kinds(r), ["secret-exposed|.env"]);
});

gtest("global ignore rules (core.excludesFile) are honoured too", async () => {
  const d = repo();
  const global = path.join(d, "..", "global-ignore-" + path.basename(d));
  fs.writeFileSync(global, ".env\n");
  git(d, "config", "core.excludesFile", global);
  put(d, ".env", ENV_WITH_KEY);
  const r = await inspectProject(d);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.protectedFiles, [".env"]);
});

gtest(".git/info/exclude is honoured", async () => {
  const d = repo();
  fs.appendFileSync(path.join(d, ".git", "info", "exclude"), ".env\n");
  put(d, ".env", ENV_WITH_KEY);
  assert.deepEqual((await inspectProject(d)).issues, []);
});

gtest("a project folder INSIDE a repository (no .git of its own) is inspected correctly", async () => {
  const d = repo();
  put(d, "learn/.env", ENV_WITH_KEY); put(d, "learn/main.py"); put(d, ".gitignore", "node_modules/\n");
  const r = await inspectProject(path.join(d, "learn"));
  assert.equal(r.state, "ok");
  assert.equal(fs.realpathSync(r.repoRoot as string), fs.realpathSync(d));
  assert.deepEqual(kinds(r), ["secret-exposed|.env"]);
  put(d, ".gitignore", ".env\n");
  assert.deepEqual((await inspectProject(path.join(d, "learn"))).issues, [], "the parent .gitignore protects it");
});

gtest("paths with spaces and unicode work", async () => {
  const d = repo();
  put(d, "My Project/ünï/.env", ENV_WITH_KEY);
  const r = await inspectProject(d);
  assert.deepEqual(r.issues[0].files, ["My Project/ünï/.env"]);
  assert.ok(r.issues[0].problem.includes("My Project/ünï/.env"));
  const t = untrackCommand("My Project/ünï/.env");
  assert.equal(t, 'git rm --cached -- "My Project/ünï/.env"');
});

gtest("private keys: a real key is flagged, a certificate is not, a public key is not", async () => {
  const d = repo();
  put(d, "deploy/id_rsa", "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n");
  put(d, "certs/server.pem", "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n");
  put(d, "deploy/id_rsa.pub", "ssh-rsa AAAA user@host\n");
  const r = await inspectProject(d);
  assert.deepEqual(kinds(r), ["secret-exposed|deploy/id_rsa"]);
  assert.equal(r.issues[0].severity, "high");
  assert.deepEqual(r.issues[0].fix?.patterns, ["/deploy/id_rsa"], "an exact, anchored path");
});

gtest("ambiguous files need evidence: a plain .npmrc is fine, one with a token is not", async () => {
  const d = repo();
  put(d, ".npmrc", "legacy-peer-deps=true\n");
  assert.deepEqual((await inspectProject(d)).issues, []);
  put(d, ".npmrc", "//registry.npmjs.org/:_authToken=abcdef1234567890\n");
  assert.equal((await inspectProject(d)).issues[0].kind, "secret-exposed");
});

gtest("node_modules not ignored: medium. Once ignored: nothing", async () => {
  const d = repo();
  put(d, "package.json", "{}"); put(d, "package-lock.json", "{}"); put(d, "node_modules/x/index.js");
  const r = await inspectProject(d);
  assert.deepEqual(kinds(r), ["generated-exposed|deps"]);
  assert.equal(r.issues[0].severity, "medium");
  assert.deepEqual(r.issues[0].fix?.patterns, ["node_modules/"]);
  assert.ok(!r.issues[0].files.some((f) => /package/.test(f)), "never suggests ignoring manifests or lock files");
  put(d, ".gitignore", "node_modules/\n");
  assert.deepEqual((await inspectProject(d)).issues, []);
});

gtest("FALSE POSITIVES avoided: venv/.pytest_cache that ignore themselves, and empty folders, are not reported", async () => {
  const d = repo();
  put(d, "venv/.gitignore", "*\n"); put(d, "venv/lib/site.py");           // Python 3.13 venvs ignore themselves
  put(d, ".pytest_cache/.gitignore", "*\n"); put(d, ".pytest_cache/v/x"); // so do pytest caches
  fs.mkdirSync(path.join(d, "node_modules"));                                // empty: nothing to commit
  assert.deepEqual((await inspectProject(d)).issues, []);
});

gtest("__pycache__ nested in source code, plus .DS_Store, one grouped caches issue", async () => {
  const d = repo();
  put(d, "src/app/main.py"); put(d, "src/app/__pycache__/main.cpython-312.pyc"); put(d, ".DS_Store");
  const r = await inspectProject(d);
  assert.deepEqual(kinds(r), ["generated-exposed|caches"]);
  assert.deepEqual([...(r.issues[0].fix?.patterns ?? [])].sort(), [".DS_Store", "__pycache__/"]);
});

gtest("a python venv named .venv or env (with pyvenv.cfg) is a dependency folder; a source folder named env is not", async () => {
  const d = repo();
  put(d, ".venv/pyvenv.cfg", "home = /usr\n"); put(d, ".venv/bin/python"); put(d, "env/settings.py");
  const r = await inspectProject(d);
  assert.deepEqual(kinds(r), ["generated-exposed|deps"]);
  assert.deepEqual(r.issues[0].files, [".venv"]);
});

gtest("build output is only informational, and committed build output is left alone", async () => {
  const d = repo();
  put(d, "package.json", "{}"); put(d, "dist/app.js");
  const r = await inspectProject(d);
  assert.equal(r.issues[0].severity, "info");
  git(d, "add", "-f", "dist/app.js");
  assert.deepEqual((await inspectProject(d)).issues, [], "tracked dist/ may be intentional (for example GitHub Pages)");
});

gtest("node_modules already tracked: a different, honest message with untrack steps", async () => {
  const d = repo();
  put(d, "node_modules/x/a.js"); git(d, "add", "-f", "node_modules/x/a.js"); git(d, "commit", "-q", "-m", "x");
  const r = await inspectProject(d);
  assert.deepEqual(kinds(r), ["generated-tracked|deps"]);
  assert.deepEqual(r.issues[0].untrack, ["git rm -r --cached -- node_modules"]);
});

gtest("fix: adds the lines, keeps CRLF, verifies with git, and the problem disappears", async () => {
  const d = repo();
  put(d, ".env", ENV_WITH_KEY); put(d, ".gitignore", "*.log\r\nbuild/\r\n");
  const issue = (await inspectProject(d)).issues[0];
  const out = await applyGitignoreFix(d, issue);
  assert.equal(out.ok, true);
  assert.equal(out.verified, true);
  const text = fs.readFileSync(path.join(d, ".gitignore"), "utf8");
  assert.ok(text.startsWith("*.log\r\nbuild/\r\n"), "existing lines are untouched");
  assert.ok(!/[^\r]\n/.test(text), "every line ending is still CRLF");
  assert.match(text, /# Added by Dock\r\n\.env\r\n/);
  assert.deepEqual((await inspectProject(d)).issues, []);
  // applying again changes nothing
  const again = await applyGitignoreFix(d, issue);
  assert.deepEqual(again.added, []);
  assert.equal(fs.readFileSync(path.join(d, ".gitignore"), "utf8"), text);
});

gtest("fix: creates a .gitignore when there is none, and uses a nested one when the file lives beside it", async () => {
  const d = repo();
  put(d, ".env", ENV_WITH_KEY);
  await applyGitignoreFix(d, (await inspectProject(d)).issues[0]);
  assert.ok(fs.existsSync(path.join(d, ".gitignore")));
  const e = repo();
  put(e, "api/.gitignore", "*.log\n"); put(e, "api/credentials", "aws_secret_access_key = " + "A".repeat(40) + "\n");
  const issue = (await inspectProject(e)).issues[0];
  assert.equal(issue.fix?.targetDir, "api");
  assert.deepEqual(issue.fix?.patterns, ["/credentials"]);
  const out = await applyGitignoreFix(e, issue);
  assert.equal(out.verified, true);
  assert.match(fs.readFileSync(path.join(e, "api", ".gitignore"), "utf8"), /\n\/credentials\n/);
});

gtest("fix: when a later rule still wins, Dock says so honestly instead of claiming success", async () => {
  const d = repo();
  put(d, ".env", "A_TOKEN=abcdef123456\n"); put(d, ".gitignore", ".env\n!.env\n");
  const out = await applyGitignoreFix(d, (await inspectProject(d)).issues[0]);
  // .env is already in the file, so nothing is appended, and the re-include rule still wins
  assert.equal(out.verified, false);
  assert.match(out.message, /still does not ignore \.env/);
  assert.equal(out.blockedBy, ".gitignore:2:!.env");
});

gtest("fix for a TRACKED file adds the pattern but tells the person it is still tracked", async () => {
  const d = repo();
  put(d, ".env", "X_SECRET=abcdef123456\n"); git(d, "add", ".env"); git(d, "commit", "-q", "-m", "x");
  const out = await applyGitignoreFix(d, (await inspectProject(d)).issues[0]);
  assert.equal(out.verified, true);
  assert.match(out.message, /still tracks the file/);
});

gtest("a git failure (for example unsafe ownership) is reported, not hidden", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dock-broken-"));
  fs.mkdirSync(path.join(d, ".git")); fs.writeFileSync(path.join(d, ".git", "HEAD"), "garbage");
  const r = await inspectProject(d);
  assert.ok(r.state === "error" || r.state === "not-repo");
  assert.deepEqual(r.issues, []);
});

test("appendToGitignore: eol, BOM, duplicates, empty file, no trailing newline", () => {
  assert.equal(appendToGitignore("", [".env"]), "# Added by Dock\n.env\n");
  assert.equal(appendToGitignore("a", [".env"]), "a\n\n# Added by Dock\n.env\n");
  assert.equal(appendToGitignore("a\n", [".env"], "x"), "a\n\n# x\n.env\n");
  assert.equal(appendToGitignore("a\r\n", [".env"]), "a\r\n\r\n# Added by Dock\r\n.env\r\n");
  assert.equal(appendToGitignore("\ufeffa\n", [".env"]), "\ufeffa\n\n# Added by Dock\n.env\n");
  assert.equal(appendToGitignore("  .env  \n", [".env"]), "  .env  \n", "a line already there is not added twice");
  assert.equal(appendToGitignore("a\n", [".env", "a"]), "a\n\n# Added by Dock\n.env\n");
});

test("quoteForShell", () => {
  assert.equal(quoteForShell(".env"), ".env");
  assert.equal(quoteForShell("a b/c"), '"a b/c"');
  assert.equal(quoteForShell('a"b$c'), '"a\\"b\\$c"');
});

test("secrets: values are never revealed", () => {
  const rule = SECRET_RULES.find((r) => r.kind === "Groq API key") as (typeof SECRET_RULES)[number];
  const text = describeSecret(rule, FAKE_GROQ);
  assert.equal(text, `gsk_… (${FAKE_GROQ.length} characters)`);
  assert.ok(!text.includes("Ab3d"));
  assert.equal(describeSecret(SECRET_RULES[SECRET_RULES.length - 1], "-----BEGIN PRIVATE KEY-----"), "a private key block");
  assert.deepEqual(scanKnownSecrets(`x = "${FAKE_GROQ}"`).kinds, ["Groq API key"]);
});

test("scanEnvText: placeholders, comments, quotes and URLs", () => {
  assert.equal(scanEnvText("# API_KEY=realvalue123456\nAPI_KEY=\nAPI_TOKEN=your_token_here\nSECRET=changeme\nPORT=8080\n").found, false);
  const s = scanEnvText("export STRIPE_SECRET=\"abcdef123456\" # live\nDATABASE_URL=postgres://user:s3cretpw@db:5432/app\nREDIS=redis://:@localhost\n");
  assert.deepEqual(s.names.sort(), ["DATABASE_URL", "STRIPE_SECRET"]);
  assert.equal(s.count, 2);
});
