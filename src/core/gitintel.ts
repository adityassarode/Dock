import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { scanSensitiveText, SensitiveFamily } from "./secrets";

/**
 * Git inspection that asks Git itself instead of guessing.
 *
 *  - Is this folder in a repository?          git rev-parse
 *  - Which files are tracked?                  git ls-files
 *  - Do the ignore rules cover this path,
 *    and which rule says so?                   git check-ignore --no-index -v   (global, nested and info/exclude rules included)
 *  - Would anything inside this folder be
 *    committed?                                git ls-files --others --exclude-standard
 *
 * It only reports what is true now. A project that is not a repository, or has nothing worth ignoring, gets no warnings.
 */

export type Severity = "critical" | "high" | "medium" | "info";
export const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, info: 3 };

export type IssueKind = "secret-tracked" | "secret-exposed" | "secret-in-template" | "generated-exposed" | "generated-tracked";

export interface GitFixPlan {
  /** Lines to add to a .gitignore. */
  patterns: string[];
  /** Folder (relative to the project, "/" separators, "" for the project folder) that holds the .gitignore to change. */
  targetDir: string;
  label: string;
}

export interface GitIssue {
  /** Stable between runs, so a dismissed notification stays dismissed. */
  id: string;
  kind: IssueKind;
  severity: Severity;
  title: string;
  /** What is wrong, in plain words. Never contains a secret value. */
  problem: string;
  /** What to do about it. */
  action: string;
  /** Paths relative to the project folder, with "/" separators. */
  files: string[];
  /** Longer, numbered steps for the details view. */
  steps: string[];
  /** The ignore rule that matched, for example ".gitignore:3:.env" or ".gitignore:5:!.env". */
  rule?: string;
  /** Safe, automatic fix. Only ever edits a .gitignore. */
  fix?: GitFixPlan;
  /** Commands that stop Git tracking a file but keep it on disk. Dock never runs them for you. */
  untrack?: string[];
}

export interface RepoInspection {
  state: "ok" | "not-repo" | "error";
  repoRoot?: string;
  issues: GitIssue[];
  /** Sensitive files that Git ignores correctly. Shown as "checked and fine". */
  protectedFiles: string[];
  /** Only when state is "error": what Git said. */
  error?: string;
  inspectedAt: number;
}

// ------------------------------------------------------------------------ running git

interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code?: number | string;
}

function runGit(args: string[], cwd: string, opts: { input?: string; timeout?: number; maxBuffer?: number } = {}): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = execFile(
      "git",
      args,
      { cwd, timeout: opts.timeout ?? 15_000, maxBuffer: opts.maxBuffer ?? 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } },
      (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { code?: number | string }) | null;
        resolve({ ok: !err, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: e ? e.code : 0 });
      },
    );
    if (opts.input !== undefined) {
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(opts.input);
    }
  });
}

// ------------------------------------------------------------------------ what counts as sensitive

export interface SensitiveClass {
  family: SensitiveFamily;
  label: string;
  /** Binary containers cannot be read, so their presence alone is treated as a credential. */
  opaque?: boolean;
  /** A .pem or .key file only counts as secret if it really holds a private key. */
  needsPrivateKeyMarker?: boolean;
  /** Files such as .npmrc are often harmless, so they only count when a credential is really inside. */
  contentRequired?: boolean;
}

const TEMPLATE = /(^|[._-])(example|sample|template|tmpl|dist|defaults?|skeleton|stub)([._-]|$)/i;
export const isTemplateName = (base: string): boolean => TEMPLATE.test(base);

/** Decides from a path alone whether a file is the kind that usually holds secrets. */
export function classifySensitive(rel: string): SensitiveClass | undefined {
  const parts = rel.split("/");
  const base = parts[parts.length - 1];
  const lower = base.toLowerCase();
  const dir = parts.slice(0, -1).map((s) => s.toLowerCase());

  if (/^\.env(\..+)?$/.test(lower) || lower === ".envrc" || /^[^/]+\.env$/.test(lower)) return { family: "env", label: "environment file" };
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(lower)) return { family: "private-key", label: "SSH private key", needsPrivateKeyMarker: true };
  if (/\.(p12|pfx|jks|keystore|ppk)$/.test(lower)) return { family: "private-key", label: "key store", opaque: true };
  if (/\.(pem|key)$/.test(lower)) return { family: "private-key", label: "key file", needsPrivateKeyMarker: true };
  if (/^(service[-_]?account|serviceaccountkey|client[-_]?secret)[^/]*\.json$/.test(lower) || /-firebase-adminsdk-[^/]*\.json$/.test(lower)) return { family: "cloud-credentials", label: "cloud credentials file" };
  if (lower === "credentials.json" || lower === "credentials" || lower === "secrets.json") return { family: "cloud-credentials", label: "credentials file" };
  if (dir.includes(".aws") && lower === "credentials") return { family: "cloud-credentials", label: "AWS credentials" };
  if ([".npmrc", ".pypirc"].includes(lower)) return { family: "cloud-credentials", label: "package registry settings", contentRequired: true };
  if ([".netrc", ".git-credentials", ".dockercfg", ".htpasswd", ".s3cfg", ".boto", ".pgpass"].includes(lower)) return { family: "cloud-credentials", label: "login settings file" };
  if (dir.includes(".docker") && lower === "config.json") return { family: "cloud-credentials", label: "Docker login file", contentRequired: true };
  if ((dir.includes(".kube") && lower === "config") || lower === "kubeconfig") return { family: "cloud-credentials", label: "cluster access file", contentRequired: true };
  if (/^terraform\.tfstate(\..+)?$/.test(lower)) return { family: "local-config", label: "Terraform state" };
  if (/\.tfvars(\.json)?$/.test(lower) || lower === "local.settings.json") return { family: "local-config", label: "local settings file", contentRequired: true };
  if (/^secrets?\.(ya?ml|toml|ini|conf)$/.test(lower) || lower === ".secrets" || /\.secrets?$/.test(lower) || lower === "master.key") return { family: "local-config", label: "secrets file" };
  return undefined;
}

export type GeneratedGroup = "deps" | "caches" | "builds";
export interface GeneratedClass {
  group: GeneratedGroup;
  /** The pattern a .gitignore should use. */
  pattern: string;
  label: string;
}

const DEPS = new Set(["node_modules", "bower_components", ".venv", "venv", ".tox", ".nox", ".gradle"]);
const CACHES = new Set(["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".parcel-cache", ".next", ".nuxt", ".turbo", ".nyc_output", "coverage", ".ipynb_checkpoints", ".angular", ".svelte-kit"]);
const BUILDS = new Set(["dist", "build", "out", "target", "bin", "obj"]);

/**
 * Classifies a folder name. Some names mean different things in different projects, so the project's own files decide:
 * `target` only for Rust or Maven, `bin` and `obj` only for .NET, `env` and `.env` only when it is really a Python virtual environment.
 */
export function classifyGeneratedDir(name: string, dirAbs: string, projectNames: ReadonlySet<string>): GeneratedClass | undefined {
  if (DEPS.has(name)) return { group: "deps", pattern: `${name}/`, label: name };
  if (name === "env" || name === ".env") {
    return fs.existsSync(path.join(dirAbs, "pyvenv.cfg")) ? { group: "deps", pattern: `${name}/`, label: `${name} (Python environment)` } : undefined;
  }
  if (CACHES.has(name)) return { group: "caches", pattern: `${name}/`, label: name };
  if (name.endsWith(".egg-info")) return { group: "caches", pattern: "*.egg-info/", label: name };
  if (BUILDS.has(name)) {
    const has = (re: RegExp): boolean => [...projectNames].some((n) => re.test(n));
    if (name === "target" && !(projectNames.has("Cargo.toml") || projectNames.has("pom.xml") || projectNames.has("build.sbt"))) return undefined;
    if ((name === "bin" || name === "obj") && !has(/\.(sln|csproj|fsproj|vbproj)$/)) return undefined;
    if (name === "out" && !(projectNames.has("package.json") || projectNames.has("pom.xml") || has(/\.(sln|csproj)$/))) return undefined;
    return { group: "builds", pattern: `${name}/`, label: name };
  }
  return undefined;
}

const GENERATED_FILES: Array<[RegExp, string]> = [[/^\.DS_Store$/, ".DS_Store"], [/^Thumbs\.db$/i, "Thumbs.db"], [/\.pyc$/, "*.pyc"]];

// ------------------------------------------------------------------------ walking the folder for candidates

interface Candidate {
  rel: string;
  isDir: boolean;
}

interface WalkResult {
  sensitive: Array<Candidate & { cls: SensitiveClass }>;
  generated: Array<Candidate & { cls: GeneratedClass }>;
  generatedFiles: Array<{ rel: string; pattern: string }>;
  topNames: Set<string>;
}

async function findCandidates(folder: string, maxEntries = 25_000, maxDepth = 8): Promise<WalkResult> {
  const res: WalkResult = { sensitive: [], generated: [], generatedFiles: [], topNames: new Set() };
  const queue: Array<{ rel: string; depth: number }> = [{ rel: "", depth: 0 }];
  let seen = 0;
  while (queue.length && seen < maxEntries) {
    const { rel, depth } = queue.shift() as { rel: string; depth: number };
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(path.join(folder, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    if (depth === 0) for (const e of entries) res.topNames.add(e.name);
    for (const e of entries) {
      seen++;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === ".git") continue;
        const gen = classifyGeneratedDir(e.name, path.join(folder, childRel), res.topNames);
        if (gen) {
          res.generated.push({ rel: childRel, isDir: true, cls: gen });
          continue; // never walk into generated folders
        }
        if (depth + 1 < maxDepth) queue.push({ rel: childRel, depth: depth + 1 });
      } else if (e.isFile() || e.isSymbolicLink()) {
        const cls = classifySensitive(childRel);
        if (cls) res.sensitive.push({ rel: childRel, isDir: false, cls });
        for (const [re, pattern] of GENERATED_FILES) if (re.test(e.name)) res.generatedFiles.push({ rel: childRel, pattern });
      }
    }
  }
  return res;
}

// ------------------------------------------------------------------------ asking git

export interface IgnoreAnswer {
  /** Raw "source:line:pattern", empty when no rule matches. */
  rule: string;
  /** A matching rule that says "ignore". False when no rule matches or the rule is a "!" re-include. */
  ignores: boolean;
}

/** Asks git which ignore rule matches each path, ignoring whether the file is tracked. */
export async function checkIgnoreRules(folder: string, rels: string[]): Promise<Map<string, IgnoreAnswer>> {
  const out = new Map<string, IgnoreAnswer>();
  if (rels.length === 0) return out;
  const parse = (stdout: string): void => {
    const f = stdout.split("\0");
    for (let i = 0; i + 3 < f.length; i += 4) {
      const [source, line, pattern, p] = [f[i], f[i + 1], f[i + 2], f[i + 3]];
      const matched = source !== "" || pattern !== "";
      out.set(p, { rule: matched ? `${source}:${line}:${pattern}` : "", ignores: matched && !pattern.startsWith("!") });
    }
  };
  const r = await runGit(["check-ignore", "--no-index", "-v", "-n", "--stdin", "-z"], folder, { input: rels.join("\0") + "\0" });
  if (r.ok || r.code === 1) {
    parse(r.stdout);
  } else {
    // One path git cannot answer for (inside a submodule, for example) must not hide the others.
    for (const rel of rels) {
      const one = await runGit(["check-ignore", "--no-index", "-v", "-n", "--stdin", "-z"], folder, { input: rel + "\0" });
      if (one.ok || one.code === 1) parse(one.stdout);
    }
  }
  return out;
}

async function trackedFiles(folder: string): Promise<Set<string> | undefined> {
  const r = await runGit(["ls-files", "-z", "--", "."], folder);
  if (!r.ok) return undefined;
  return new Set(r.stdout.split("\0").filter(Boolean));
}

/** True when Git would commit something inside this folder (it has untracked files that no rule ignores). */
async function wouldCommitInside(folder: string, relDir: string): Promise<boolean> {
  const r = await runGit(["ls-files", "-z", "-o", "--exclude-standard", "--directory", "--no-empty-directory", "--", `${relDir}/`], folder, { maxBuffer: 8 * 1024 * 1024 });
  if (!r.ok && r.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return false;
  return r.stdout.length > 0 || r.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
}

// ------------------------------------------------------------------------ quoting commands for the person to run

export function quoteForShell(p: string): string {
  if (/^[\w@%+=:,./-]+$/.test(p)) return p;
  return `"${p.replace(/(["\\$`])/g, "\\$1")}"`;
}
export const untrackCommand = (rel: string, recursive = false): string => `git rm ${recursive ? "-r " : ""}--cached -- ${quoteForShell(rel)}`;

// ------------------------------------------------------------------------ the inspection

const MAX_READ = 256 * 1024;

async function readText(abs: string): Promise<string | undefined> {
  try {
    const st = await fs.promises.stat(abs);
    if (!st.isFile() || st.size > 1024 * 1024) return undefined;
    const fh = await fs.promises.open(abs, "r");
    try {
      const buf = Buffer.alloc(Math.min(st.size, MAX_READ));
      await fh.read(buf, 0, buf.length, 0);
      return buf.toString("utf8");
    } finally {
      await fh.close();
    }
  } catch {
    return undefined;
  }
}

const list = (items: string[], max = 4): string => (items.length <= max ? items.join(", ") : `${items.slice(0, max).join(", ")} and ${items.length - max} more`);
const GENERATED_TITLES: Record<GeneratedGroup, string> = {
  deps: "Dependency folders are not ignored",
  caches: "Cache and generated folders are not ignored",
  builds: "Build output is not ignored",
};
const GENERATED_SEVERITY: Record<GeneratedGroup, Severity> = { deps: "medium", caches: "medium", builds: "info" };

/** Chooses which .gitignore to edit: one next to the file if it has its own, otherwise the project's. */
export function ignoreTargetDir(folder: string, rel: string): string {
  const dir = path.posix.dirname(rel);
  if (dir !== "." && fs.existsSync(path.join(folder, ...dir.split("/"), ".gitignore"))) return dir;
  return "";
}

export async function inspectProject(folder: string): Promise<RepoInspection> {
  const base: RepoInspection = { state: "ok", issues: [], protectedFiles: [], inspectedAt: Date.now() };
  const top = await runGit(["rev-parse", "--show-toplevel"], folder, { timeout: 8000 });
  if (!top.ok) {
    if (top.code === "ENOENT") return { ...base, state: "not-repo" }; // git is not installed
    if (/not a git repository/i.test(top.stderr)) return { ...base, state: "not-repo" };
    return { ...base, state: "error", error: top.stderr.split("\n").find((l) => l.trim()) ?? "Git could not read this folder." };
  }
  base.repoRoot = path.resolve(top.stdout.trim());

  const [walk, tracked] = await Promise.all([findCandidates(folder), trackedFiles(folder)]);
  if (!tracked) return { ...base, state: "error", error: "Git could not list the tracked files." };
  const trackedDirs = new Set<string>();
  for (const t of tracked) {
    let i = t.indexOf("/");
    while (i !== -1) {
      trackedDirs.add(t.slice(0, i));
      i = t.indexOf("/", i + 1);
    }
  }

  const asked = [...new Set([...walk.sensitive.map((s) => s.rel), ...walk.generated.map((g) => g.rel), ...walk.generatedFiles.map((g) => g.rel)])];
  const rules = await checkIgnoreRules(folder, asked);

  // ---- sensitive files
  for (const s of walk.sensitive) {
    const rule = rules.get(s.rel);
    if (!rule) continue; // git could not answer for this path (inside a submodule, for example). Say nothing rather than guess.
    const isTracked = tracked.has(s.rel);
    const ignored = !!rule?.ignores && !isTracked;
    const template = isTemplateName(path.posix.basename(s.rel));
    const text = s.cls.opaque ? undefined : await readText(path.join(folder, ...s.rel.split("/")));
    let scan = text !== undefined ? scanSensitiveText(text, s.cls.family) : { found: false, kinds: [] as string[], names: [] as string[], count: 0 };
    if (s.cls.needsPrivateKeyMarker && !(text && /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text))) {
      if (!template) continue; // a certificate or public key: not a secret
      scan = { ...scan, found: false };
    }
    if (s.cls.opaque) scan = { found: true, kinds: [s.cls.label], names: [], count: 1 };
    if (s.cls.contentRequired && !scan.found) continue;

    if (ignored) {
      if (!template) base.protectedFiles.push(s.rel);
      continue;
    }
    if (template) {
      if (!scan.found) continue; // an example file with placeholders is how it should be
      base.issues.push(makeTemplateIssue(folder, s.rel, scan.kinds, scan.names, isTracked));
      continue;
    }
    base.issues.push(makeSensitiveIssue(folder, s.rel, s.cls, scan.found, scan.kinds, scan.names, isTracked, rule));
  }

  // ---- generated folders and files
  const exposed: Record<GeneratedGroup, GeneratedClass[]> = { deps: [], caches: [], builds: [] };
  const trackedGen: GeneratedClass[] = [];
  for (const g of walk.generated) {
    const rule = rules.get(g.rel);
    if (!rule) continue;
    if (trackedDirs.has(g.rel)) {
      if (g.cls.group !== "builds") trackedGen.push({ ...g.cls, label: g.rel });
      continue;
    }
    if (rule?.ignores) continue;
    if (!(await wouldCommitInside(folder, g.rel))) continue; // empty, or everything inside is ignored by its own .gitignore
    exposed[g.cls.group].push({ ...g.cls, label: g.rel });
  }
  const files: Array<{ rel: string; pattern: string }> = [];
  for (const f of walk.generatedFiles) {
    const fr = rules.get(f.rel);
    if (!fr || tracked.has(f.rel) || fr.ignores) continue;
    // a .pyc inside a cache folder is already covered by that folder's issue
    if (walk.generated.some((g) => f.rel.startsWith(g.rel + "/"))) continue;
    files.push(f);
  }
  for (const group of ["deps", "caches", "builds"] as GeneratedGroup[]) {
    const items = exposed[group];
    const extra = group === "caches" ? files : [];
    if (items.length === 0 && extra.length === 0) continue;
    const patterns = [...new Set([...items.map((i) => i.pattern), ...extra.map((f) => f.pattern)])];
    const names = [...items.map((i) => i.label), ...extra.map((f) => f.rel)];
    base.issues.push({
      id: `generated-exposed|${group}`,
      kind: "generated-exposed",
      severity: GENERATED_SEVERITY[group],
      title: GENERATED_TITLES[group],
      problem:
        group === "deps"
          ? `${list(names)} would be saved in git. These folders are rebuilt from your dependency list and can hold thousands of files.`
          : group === "caches"
            ? `${list(names)} would be saved in git. They are created automatically and change all the time.`
            : `${list(names)} would be saved in git. Build output is normally rebuilt from your code. Skip this if you publish it on purpose.`,
      action: `Add ${patterns.join(", ")} to .gitignore.`,
      files: names.map((n) => n.replace(/ \(.*\)$/, "")),
      steps: [`Add these lines to .gitignore: ${patterns.join(", ")}`, "Check git status. They should no longer be listed."],
      fix: { patterns, targetDir: "", label: `Add ${patterns.length === 1 ? patterns[0] : `${patterns.length} patterns`} to .gitignore` },
    });
  }
  if (trackedGen.length) {
    const names = trackedGen.map((t) => t.label);
    base.issues.push({
      id: "generated-tracked|deps",
      kind: "generated-tracked",
      severity: "medium",
      title: "Dependency or cache folders are already saved in git",
      problem: `${list(names)} ${names.length === 1 ? "is" : "are"} tracked by git. Adding it to .gitignore will not stop git tracking files it already has.`,
      action: "Stop tracking it (your files stay on disk), then ignore it.",
      files: names,
      steps: ["Add the folder to .gitignore (Dock can do this).", "Stop tracking it: " + names.map((n) => untrackCommand(n, true)).join("  ·  "), "Commit the change."],
      untrack: names.map((n) => untrackCommand(n, true)),
      fix: { patterns: trackedGen.map((t) => t.pattern), targetDir: "", label: "Add to .gitignore" },
    });
  }
  const secretFirst = (i: GitIssue): number => (i.kind.startsWith("secret-") ? 0 : 1);
  base.issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || secretFirst(a) - secretFirst(b) || a.id.localeCompare(b.id));
  base.protectedFiles.sort();
  return base;
}

/** The lines to add. `.env` files get a general rule with exceptions for the example files. Other files get their exact path. */
function patternsFor(rel: string, targetDir: string): string[] {
  const b = path.posix.basename(rel);
  if (/^\.env(\..+)?$/.test(b)) return [".env", ".env.*", "!.env.example", "!.env.sample", "!.env.template"];
  const relToTarget = targetDir ? rel.slice(targetDir.length + 1) : rel;
  return [`/${relToTarget}`];
}

function makeSensitiveIssue(folder: string, rel: string, cls: SensitiveClass, hasSecrets: boolean, kinds: string[], names: string[], tracked: boolean, rule: IgnoreAnswer | undefined): GitIssue {
  const name = path.posix.basename(rel);
  const what = hasSecrets ? (kinds.length ? kinds.join(", ") : "credentials") : "";
  const targetDir = ignoreTargetDir(folder, rel);
  const where = targetDir ? `${targetDir}/.gitignore` : ".gitignore";
  const patterns = patternsFor(rel, targetDir);
  const nameNote = names.length ? ` Settings holding values: ${list(names, 6)}.` : "";
  const rotate = "Treat every credential in the file as exposed and make new ones, especially if this repository was ever pushed or shared.";

  if (tracked) {
    const cmd = untrackCommand(rel);
    const ruleNote = rule?.ignores ? ` A rule (${rule.rule.split(":")[0]} line ${rule.rule.split(":")[1]}) already matches it, but ignore rules do not apply to files git already tracks.` : "";
    return {
      id: `secret-tracked|${rel}`,
      kind: "secret-tracked",
      severity: hasSecrets ? "critical" : "high",
      title: "Sensitive file is saved in git",
      problem: `${rel} (${cls.label}) is already tracked by git${hasSecrets ? ` and appears to contain ${what}` : ""}.${ruleNote}${nameNote}`,
      action: `Stop tracking it, ignore it, and replace its credentials. Run: ${cmd}`,
      files: [rel],
      rule: rule?.rule || undefined,
      steps: [
        rotate,
        `Stop git tracking the file but keep your copy: ${cmd}`,
        `Add it to ${where} so it is not added again (Dock can do this).`,
        "Commit the change. If it was already pushed, removing it from past commits is a separate, destructive step (git filter-repo or BFG) that Dock never does for you.",
      ],
      untrack: [cmd],
      fix: { patterns, targetDir, label: `Add ${name} to ${where}` },
    };
  }
  const reinclude = rule && rule.rule && !rule.ignores ? ` A rule (${rule.rule.split(":")[0]} line ${rule.rule.split(":")[1]}: ${rule.rule.split(":").slice(2).join(":")}) switches ignoring back off for it.` : "";
  return {
    id: `secret-exposed|${rel}`,
    kind: "secret-exposed",
    severity: hasSecrets ? "high" : "medium",
    title: "Sensitive file is not ignored",
    problem: `${rel} (${cls.label}) is not covered by your ignore rules, so the next commit would include it${hasSecrets ? ` along with ${what}` : ""}.${reinclude}${nameNote}`,
    action: `Add ${name} to ${where}.`,
    files: [rel],
    rule: rule?.rule || undefined,
    steps: [`Add ${patterns.filter((p) => !p.startsWith("!")).join(", ")} to ${where} (Dock can do this).`, reinclude ? "Remove or move the rule that re-includes the file, because it comes later and wins." : "Check git status. The file should no longer be listed.", hasSecrets ? "If it was ever committed or pushed before, " + rotate.charAt(0).toLowerCase() + rotate.slice(1) : "Keep a copy named .env.example without real values so others know what to set."],
    fix: { patterns, targetDir, label: `Add ${name} to ${where}` },
  };
}

function makeTemplateIssue(folder: string, rel: string, kinds: string[], names: string[], tracked: boolean): GitIssue {
  const nameNote = names.length ? ` Settings holding values: ${list(names, 6)}.` : "";
  return {
    id: `secret-in-template|${rel}`,
    kind: "secret-in-template",
    severity: "medium",
    title: "Example file contains real-looking credentials",
    problem: `${rel} is an example file${tracked ? " saved in git" : ""}, but it appears to contain ${kinds.join(", ") || "credentials"}. Example files should only hold placeholders.${nameNote}`,
    action: "Replace the values with placeholders such as YOUR_KEY_HERE, and replace the credentials if they are real.",
    files: [rel],
    steps: ["Edit the file and replace every real value with a placeholder.", "If the values were real, make new credentials and stop using the old ones."],
  };
}

// ------------------------------------------------------------------------ fixing .gitignore

/** Appends patterns to .gitignore text. Keeps the file's own line endings, skips lines already there, adds a short comment. */
export function appendToGitignore(existing: string, patterns: string[], comment = "Added by Dock"): string {
  const eol = /\r\n/.test(existing) ? "\r\n" : "\n";
  const bom = existing.startsWith("\ufeff") ? "\ufeff" : "";
  const body = bom ? existing.slice(1) : existing;
  const have = new Set(body.split(/\r?\n/).map((l) => l.trim()));
  const missing = patterns.filter((p) => !have.has(p));
  if (missing.length === 0) return existing;
  let text = body;
  if (text.length > 0 && !text.endsWith("\n")) text += eol;
  if (text.length > 0) text += eol;
  text += `# ${comment}${eol}${missing.join(eol)}${eol}`;
  return bom + text;
}

export interface FixOutcome {
  ok: boolean;
  /** The .gitignore that was changed. */
  target: string;
  added: string[];
  /** Whether git now ignores the file (checked with git, not assumed). */
  verified?: boolean;
  /** When verification failed: the rule that still wins. */
  blockedBy?: string;
  message: string;
}

/** Applies the safe fix: only ever adds lines to a .gitignore, then asks git whether it worked. */
export async function applyGitignoreFix(folder: string, issue: GitIssue): Promise<FixOutcome> {
  if (!issue.fix) return { ok: false, target: "", added: [], message: "This problem has no automatic fix." };
  const target = path.join(folder, ...(issue.fix.targetDir ? issue.fix.targetDir.split("/") : []), ".gitignore");
  let existing = "";
  try {
    existing = await fs.promises.readFile(target, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return { ok: false, target, added: [], message: `Dock could not read ${path.basename(target)}: ${(e as Error).message}` };
  }
  const next = appendToGitignore(existing, issue.fix.patterns);
  const have = new Set(existing.split(/\r?\n/).map((l) => l.trim()));
  const added = issue.fix.patterns.filter((p) => !have.has(p));
  try {
    if (next !== existing) await fs.promises.writeFile(target, next, "utf8");
  } catch (e) {
    return { ok: false, target, added: [], message: `Dock could not write ${target}: ${(e as Error).message}` };
  }
  // Check with git itself that the fix did what it should, instead of assuming.
  const answers = await checkIgnoreRules(folder, issue.files);
  const stillOpen = [...answers.entries()].find(([, a]) => !a.ignores);
  const shown = path.relative(folder, target) || ".gitignore";
  if (stillOpen) {
    const why = stillOpen[1].rule ? ` because of ${stillOpen[1].rule}` : "";
    return { ok: true, target, added, verified: false, blockedBy: stillOpen[1].rule || undefined, message: `Dock updated ${shown}, but git still does not ignore ${stillOpen[0]}${why}. A later rule wins, so edit or remove that rule.` };
  }
  const stillTracked = issue.kind.endsWith("tracked");
  return {
    ok: true,
    target,
    added,
    verified: true,
    message: stillTracked ? `Added to ${shown}. Git still tracks the file, so also run the untrack command from the details.` : `${shown} now ignores ${issue.files.join(", ")}. Git confirmed it.`,
  };
}
