import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { HEAVY_DIRS } from "./detect";
import { canonicalPath, canonicalPathAsync, describeFsError, keyIsInside, keyOfCanonical, pathKey } from "./paths";

// ---------------------------------------------------------------- what makes a folder a project

export interface ProjectKindHit {
  kind: string;
  /** The file or folder that proves it, for example "package.json". */
  source: string;
}

/** Files whose name alone says "this is a project". `.gitignore`, README and LICENSE are deliberately NOT here. */
const STRONG_FILES: Record<string, string> = {
  "package.json": "Node.js",
  "deno.json": "Deno",
  "deno.jsonc": "Deno",
  "pyproject.toml": "Python",
  "setup.py": "Python",
  "setup.cfg": "Python",
  Pipfile: "Python",
  "requirements.txt": "Python",
  "Cargo.toml": "Rust",
  "go.mod": "Go",
  "go.work": "Go",
  "pom.xml": "Java",
  "build.gradle": "Java / Kotlin",
  "build.gradle.kts": "Java / Kotlin",
  "settings.gradle": "Java / Kotlin",
  "settings.gradle.kts": "Java / Kotlin",
  "build.sbt": "Scala",
  "CMakeLists.txt": "C / C++",
  "meson.build": "C / C++",
  "conanfile.txt": "C / C++",
  "conanfile.py": "C / C++",
  "vcpkg.json": "C / C++",
  "composer.json": "PHP",
  Gemfile: "Ruby",
  "pubspec.yaml": "Flutter / Dart",
  "Package.swift": "Swift",
  "mix.exs": "Elixir",
  "platformio.ini": "PlatformIO",
  "stack.yaml": "Haskell",
  "dune-project": "OCaml",
  "project.clj": "Clojure",
  "deps.edn": "Clojure",
  "Project.toml": "Julia",
  WORKSPACE: "Bazel",
  "MODULE.bazel": "Bazel",
};

/** Project files that are recognised by their ending, for example `App.sln`. */
const STRONG_EXTENSIONS: Array<[string, string]> = [
  [".sln", ".NET"],
  [".slnx", ".NET"],
  [".csproj", ".NET"],
  [".fsproj", ".NET"],
  [".vbproj", ".NET"],
  [".vcxproj", "C / C++ (Visual Studio)"],
  [".xcodeproj", "Xcode"],
  [".uproject", "Unreal Engine"],
  [".cabal", "Haskell"],
  [".Rproj", "R"],
];

/** Weaker signs: still a real project folder, but only if nothing stronger is there. */
const WEAK_FILES: Record<string, string> = {
  Makefile: "Make",
  Dockerfile: "Docker",
  "docker-compose.yml": "Docker",
  "docker-compose.yaml": "Docker",
  "compose.yaml": "Docker",
  "compose.yml": "Docker",
};

/**
 * Decides from the names inside a folder whether it is a project.
 * A lone `.gitignore` is never enough. A `.git` entry (folder, or file for worktrees) is: it is a repository.
 */
export function classifyProject(names: Iterable<string>): ProjectKindHit | undefined {
  const set = new Set(names);
  for (const [file, kind] of Object.entries(STRONG_FILES)) if (set.has(file)) return { kind: set.has("manage.py") && kind === "Python" ? "Python · Django" : kind, source: file };
  for (const name of set) for (const [ext, kind] of STRONG_EXTENSIONS) if (name.endsWith(ext) && name.length > ext.length) return { kind, source: name };
  for (const [file, kind] of Object.entries(WEAK_FILES)) if (set.has(file)) return { kind, source: file };
  if (set.has(".git")) return { kind: "Git repository", source: ".git" };
  return undefined;
}

// ---------------------------------------------------------------- where to look

/** Places where many developers keep their projects. */
export const COMMON_ROOTS = [
  "~/Projects", "~/projects", "~/dev", "~/Dev", "~/code", "~/Code", "~/src", "~/repos", "~/Repos",
  "~/workspace", "~/Workspace", "~/GitHub", "~/Github", "~/git", "~/Developer", "~/Documents/GitHub",
  "~/Documents/Projects", "~/Documents/Code", "~/Desktop",
];

export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function existingCommonRoots(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of COMMON_ROOTS) {
    const abs = path.resolve(expandHome(r));
    const key = pathKey(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.statSync(abs).isDirectory()) out.push(abs);
    } catch {
      /* not there */
    }
  }
  return out;
}

export interface ScanRoot {
  path: string;
  /** How many folder levels below the root to look into. */
  depth: number;
  /** Why Dock looks here, shown to the person. */
  why: string;
}

export interface ScanRootInput {
  home: string;
  /** Folders the person chose just for this scan. */
  extra?: string[];
  /** `dock.watchedRoots`. */
  watched: string[];
  /** The Dock workspace location and the additional ones. */
  dockLocations: string[];
  /** Local folders of the projects that are already in Dock. */
  registered: string[];
  depth: number;
  exists?: (p: string) => boolean;
}

/**
 * The folders to scan. Before this, Dock only looked in a short fixed list of guessed folders, so projects anywhere else
 * were never seen. Now it also looks next to the projects you already added, in your Dock locations, and (shallowly) in
 * Documents and your home folder.
 */
export function buildScanRoots(input: ScanRootInput): ScanRoot[] {
  const exists = input.exists ?? ((p: string): boolean => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
  const home = path.resolve(input.home);
  const best = new Map<string, ScanRoot>();
  const add = (p: string, depth: number, why: string): void => {
    const abs = path.resolve(expandHome(p));
    if (path.dirname(abs) === abs) return; // never a whole drive
    if (!exists(abs)) return;
    const key = pathKey(abs);
    const prev = best.get(key);
    if (!prev || depth > prev.depth) best.set(key, { path: abs, depth, why: prev && prev.depth >= depth ? prev.why : why });
  };
  for (const p of input.extra ?? []) add(p, Math.max(input.depth, 3), "A folder you chose");
  for (const p of input.watched) add(p, input.depth, "Watched folder");
  for (const p of input.dockLocations) add(p, input.depth, "Dock workspace location");
  for (const p of COMMON_ROOTS) add(p, Math.min(input.depth, 3), "Common projects folder");
  for (const p of input.registered) {
    const parent = path.dirname(path.resolve(p));
    add(parent, keyOfCanonical(canonicalPath(parent)) === keyOfCanonical(canonicalPath(home)) ? 1 : 2, "Next to a project already in Dock");
  }
  add(path.join(home, "Documents"), 2, "Documents");
  add(home, 1, "Home folder");
  // Deepest first: a folder reached by a shallow root is not skipped if a deeper root covers it.
  return [...best.values()].sort((a, b) => b.depth - a.depth);
}

// ---------------------------------------------------------------- scanning

export interface FoundProject {
  /** Canonical (real) path. Two links to the same folder give one result. */
  path: string;
  /** The path as it was met while scanning. Differs from `path` when a symbolic link was followed. */
  shownPath: string;
  name: string;
  kind: string;
  source: string;
  /** Canonical path of another found project that contains this one. */
  nestedIn?: string;
  viaSymlink: boolean;
  root: string;
}

export interface Unreadable {
  path: string;
  reason: string;
  code?: string;
  /** "root" means a place Dock was asked to scan. "folder" means a folder met on the way. */
  where: "root" | "folder";
}

export interface ScanResult {
  projects: FoundProject[];
  unreadable: Unreadable[];
  scannedRoots: string[];
  /** Roots that do not exist (anymore). */
  missingRoots: string[];
  foldersVisited: number;
  /** Set when the scan stopped early. The results are then incomplete. */
  truncated?: "projects" | "folders" | "time";
  cancelled: boolean;
}

export interface ScanOptions {
  maxProjects?: number;
  maxFolders?: number;
  timeoutMs?: number;
  /** How many levels below a found project are still searched for nested projects. */
  nestedDepth?: number;
  signal?: { aborted: boolean };
  onProgress?: (p: { folders: number; projects: number; current: string }) => void;
}

/** Names that are never worth entering, anywhere. */
const SKIP_ANYWHERE = new Set([...HEAVY_DIRS, "$RECYCLE.BIN", "System Volume Information", "Windows", "Program Files", "Program Files (x86)", "ProgramData", "lost+found", "site-packages"]);
/** Names skipped only directly inside the home folder. */
const SKIP_IN_HOME = new Set(["Library", "AppData", "Application Data", "Local Settings", "Applications", "Music", "Movies", "Pictures", "Videos", "Downloads", "Public", "snap"]);

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

/**
 * Looks for real projects inside the given roots.
 * It follows symbolic links once, keeps going inside a project to find nested ones, and never hides a failure:
 * every folder it could not read is listed with the real reason.
 */
export async function scanForProjects(roots: ScanRoot[], opts: ScanOptions = {}): Promise<ScanResult> {
  const maxProjects = opts.maxProjects ?? 500;
  const maxFolders = opts.maxFolders ?? 30000;
  const deadline = Date.now() + (opts.timeoutMs ?? 60_000);
  const nestedDepth = opts.nestedDepth ?? 2;
  const home = pathKey(os.homedir());

  const result: ScanResult = { projects: [], unreadable: [], scannedRoots: [], missingRoots: [], foldersVisited: 0, cancelled: false };
  const foundKeys = new Set<string>();
  /** The most levels still allowed when a folder was entered. A folder is walked again only if more levels are now allowed. */
  const entered = new Map<string, number>();
  let sinceYield = 0;

  const stop = (): boolean => {
    if (opts.signal?.aborted) { result.cancelled = true; return true; }
    if (result.projects.length >= maxProjects) { result.truncated ??= "projects"; return true; }
    if (result.foldersVisited >= maxFolders) { result.truncated ??= "folders"; return true; }
    if (Date.now() > deadline) { result.truncated ??= "time"; return true; }
    return false;
  };

  const walk = async (shown: string, real: string, key: string, levelsLeft: number, isRoot: boolean, enclosing: string | undefined, viaSymlink: boolean, root: string): Promise<void> => {
    if (stop()) return;
    const prev = entered.get(key);
    if (prev !== undefined && prev >= levelsLeft) return;
    entered.set(key, levelsLeft);

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(shown, { withFileTypes: true });
    } catch (e) {
      const d = describeFsError(e);
      result.unreadable.push({ path: shown, reason: d.reason, code: d.code, where: isRoot ? "root" : "folder" });
      return;
    }
    result.foldersVisited++;
    if (++sinceYield >= 25) {
      sinceYield = 0;
      opts.onProgress?.({ folders: result.foldersVisited, projects: result.projects.length, current: shown });
      await tick();
    }

    let nextEnclosing = enclosing;
    let nextLevels = levelsLeft;
    if (!isRoot) {
      const hit = classifyProject(entries.map((e) => e.name));
      if (hit) {
        if (!foundKeys.has(key)) {
          foundKeys.add(key);
          result.projects.push({ path: real, shownPath: shown, name: path.basename(real) || real, kind: hit.kind, source: hit.source, nestedIn: enclosing, viaSymlink, root });
        }
        nextEnclosing = real;
        nextLevels = Math.min(levelsLeft, nestedDepth);
      }
    }
    if (nextLevels <= 0) return;

    const isHome = key === home;
    for (const e of entries) {
      if (stop()) return;
      const name = e.name;
      if (name.startsWith(".") || SKIP_ANYWHERE.has(name) || (isHome && SKIP_IN_HOME.has(name))) continue;
      const child = path.join(shown, name);
      let isDir = e.isDirectory();
      let childSymlink = false;
      if (!isDir && e.isSymbolicLink()) {
        try {
          isDir = (await fs.promises.stat(child)).isDirectory();
          childSymlink = isDir;
        } catch {
          continue; // a broken link is not a failed scan
        }
      }
      if (!isDir) continue;
      const childReal = childSymlink ? await canonicalPathAsync(child) : path.join(real, name);
      await walk(child, childReal, keyOfCanonical(childReal), nextLevels - 1, false, nextEnclosing, viaSymlink || childSymlink, root);
    }
  };

  for (const r of roots) {
    if (stop()) break;
    const abs = path.resolve(r.path);
    let real: string;
    try {
      const st = await fs.promises.stat(abs);
      if (!st.isDirectory()) { result.missingRoots.push(abs); continue; }
      real = await canonicalPathAsync(abs);
    } catch (e) {
      const d = describeFsError(e);
      if (d.code === "ENOENT") result.missingRoots.push(abs);
      else result.unreadable.push({ path: abs, reason: d.reason, code: d.code, where: "root" });
      continue;
    }
    result.scannedRoots.push(abs);
    await walk(abs, real, keyOfCanonical(real), r.depth, true, undefined, false, abs);
  }
  opts.onProgress?.({ folders: result.foldersVisited, projects: result.projects.length, current: "" });
  result.projects.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  return result;
}

// ---------------------------------------------------------------- comparing with what is in Dock

export interface RegisteredRef {
  id: string;
  name: string;
  /** Local folder path of the project. */
  path: string;
}

export interface FreshProject extends FoundProject {
  /** The person removed this project from Dock earlier. */
  removedEarlier?: boolean;
  /** Name of a project already in Dock that contains this one. */
  insideRegistered?: string;
}
export interface KnownProject extends FoundProject {
  registered: RegisteredRef;
}
export interface Comparison {
  fresh: FreshProject[];
  already: KnownProject[];
}

/**
 * Splits found projects into "already in Dock" and "new".
 * This compares real locations, not strings: a trailing slash, `..`, a symbolic link, a different upper/lower case on
 * Windows and macOS, or a different Dock name for the same folder all count as the same project.
 */
export function compareWithRegistered(found: FoundProject[], registered: RegisteredRef[], removedPaths: string[] = []): Comparison {
  const reg = new Map<string, RegisteredRef>();
  for (const r of registered) {
    const k = pathKey(r.path);
    if (!reg.has(k)) reg.set(k, r);
  }
  const removed = new Set(removedPaths.map((p) => pathKey(p)));
  const seen = new Set<string>();
  const out: Comparison = { fresh: [], already: [] };
  for (const f of found) {
    const k = pathKey(f.path);
    if (seen.has(k)) continue;
    seen.add(k);
    const hit = reg.get(k);
    if (hit) {
      out.already.push({ ...f, registered: hit });
      continue;
    }
    const fresh: FreshProject = { ...f };
    if (removed.has(k)) fresh.removedEarlier = true;
    for (const [rk, r] of reg) if (keyIsInside(k, rk)) { fresh.insideRegistered = r.name; break; }
    out.fresh.push(fresh);
  }
  return out;
}

/** Plain list of project folders found in the roots. Used by the quiet scan of watched folders. */
export async function discoverProjects(roots: string[], depth = 3, max = 300): Promise<string[]> {
  const res = await scanForProjects(roots.map((r) => ({ path: expandHome(r), depth, why: "Watched folder" })), { maxProjects: max });
  // The quiet scan adds projects by itself, so it leaves out nested ones (for example every package of a monorepo).
  return res.projects.filter((p) => !p.nestedIn).map((p) => p.shownPath);
}
