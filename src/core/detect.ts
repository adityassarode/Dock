import * as fs from "fs";
import * as path from "path";
import { EnvInfo, ShellKind } from "./types";

export const HEAVY_DIRS = new Set([
  "node_modules", ".git", ".venv", "venv", "env", ".virtualenv", "__pycache__",
  ".cache", ".pixi", ".tox", ".mypy_cache", ".pytest_cache", ".ipynb_checkpoints",
  "out", "dist", "build", ".next", "target", "checkpoints", "ckpt", "wandb",
  "mlruns", "lightning_logs", "data", "datasets", "weights", "runs",
]);

function readText(file: string, maxBytes = 200_000): string {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > maxBytes) return "";
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

const exists = (p: string): boolean => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

export interface ProjectKind {
  /** For example "Node.js" or "Python". */
  label: string;
  /** The file that proves it, for example "package.json". */
  source: string;
}

// Order matters: the first match wins.
const MARKERS: Array<[string, string]> = [
  ["package.json", "Node.js"],
  ["pubspec.yaml", "Flutter / Dart"],
  ["Cargo.toml", "Rust"],
  ["go.mod", "Go"],
  ["pyproject.toml", "Python"],
  ["requirements.txt", "Python"],
  ["setup.py", "Python"],
  ["Pipfile", "Python"],
  ["pom.xml", "Java"],
  ["build.gradle", "Java / Kotlin"],
  ["build.gradle.kts", "Java / Kotlin"],
  ["composer.json", "PHP"],
  ["Gemfile", "Ruby"],
  ["Package.swift", "Swift"],
  ["CMakeLists.txt", "C / C++"],
  ["platformio.ini", "PlatformIO"],
  ["mix.exs", "Elixir"],
  ["deno.json", "Deno"],
  ["docker-compose.yml", "Docker"],
  ["compose.yaml", "Docker"],
];

/** Only states what a marker file proves. It never guesses from library names. */
export function detectKind(folder: string): ProjectKind | undefined {
  let entries: string[];
  try {
    entries = fs.readdirSync(folder);
  } catch {
    return undefined;
  }
  const set = new Set(entries);
  for (const [file, label] of MARKERS) {
    if (!set.has(file)) continue;
    if (file === "package.json") {
      const fw = nodeFramework(path.join(folder, file));
      return { label: fw ? `Node.js · ${fw}` : label, source: file };
    }
    if (label === "Python" && set.has("manage.py")) return { label: "Python · Django", source: "manage.py" };
    return { label, source: file };
  }
  const sln = entries.find((e) => e.endsWith(".sln") || e.endsWith(".csproj"));
  if (sln) return { label: ".NET", source: sln };
  if (entries.some((e) => e.endsWith(".ino"))) return { label: "Arduino", source: entries.find((e) => e.endsWith(".ino")) as string };
  return undefined;
}

// Direct dependencies only. These come straight from package.json.
const NODE_FRAMEWORKS: Array<[string, string]> = [
  ["next", "Next.js"], ["nuxt", "Nuxt"], ["@angular/core", "Angular"], ["@nestjs/core", "NestJS"],
  ["react-native", "React Native"], ["expo", "Expo"], ["svelte", "Svelte"], ["vue", "Vue"],
  ["react", "React"], ["express", "Express"], ["fastify", "Fastify"], ["electron", "Electron"],
];

function nodeFramework(pkgFile: string): string | undefined {
  try {
    const pkg = JSON.parse(readText(pkgFile));
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    for (const [dep, label] of NODE_FRAMEWORKS) if (dep in deps) return label;
  } catch {
    /* ignore */
  }
  return undefined;
}

export function detectEnv(folder: string): EnvInfo {
  for (const n of [".venv", "venv", "env", ".virtualenv"]) {
    const p = path.join(folder, n);
    if (exists(path.join(p, "pyvenv.cfg"))) return { kind: "venv", path: p, name: n };
  }
  if (exists(path.join(folder, "pixi.toml")) || exists(path.join(folder, "pixi.lock"))) {
    return { kind: "pixi", name: "pixi" };
  }
  const pyproject = readText(path.join(folder, "pyproject.toml"));
  if (/\[tool\.poetry\]/.test(pyproject) || exists(path.join(folder, "poetry.lock"))) {
    return { kind: "poetry", name: "poetry" };
  }
  for (const f of ["environment.yml", "environment.yaml"]) {
    const m = readText(path.join(folder, f)).match(/^name:\s*([^\s#]+)/m);
    if (m) return { kind: "conda", name: m[1] };
  }
  return { kind: "none" };
}

export function shellKindFor(shellPath: string | undefined): ShellKind {
  const base = path.basename(shellPath ?? "").toLowerCase();
  if (base.includes("pwsh") || base.includes("powershell")) return "powershell";
  if (base === "cmd" || base === "cmd.exe") return "cmd";
  return "posix";
}

export function activationCommand(env: EnvInfo, shell: ShellKind): string | undefined {
  switch (env.kind) {
    case "venv": {
      if (!env.path) return undefined;
      const hasScripts = exists(path.join(env.path, "Scripts"));
      const hasBin = exists(path.join(env.path, "bin"));
      if (shell === "powershell") return `& "${path.join(env.path, "Scripts", "Activate.ps1")}"`;
      if (shell === "cmd") return `"${path.join(env.path, "Scripts", "activate.bat")}"`;
      const sub = hasBin || !hasScripts ? "bin" : "Scripts";
      return `source "${env.path.replace(/\\/g, "/")}/${sub}/activate"`;
    }
    case "conda":
      return env.name ? `conda activate ${env.name}` : undefined;
    case "pixi":
      return "pixi shell";
    case "poetry":
      if (shell === "powershell") return "Invoke-Expression (poetry env activate)";
      if (shell === "cmd") return "poetry shell";
      return 'eval "$(poetry env activate)"';
    default:
      return undefined;
  }
}

export interface CommandSuggestion {
  label: string;
  command: string;
}

/** Commands people usually run. Every suggestion comes from a file that exists in the folder. */
export function suggestRunCommands(folder: string): CommandSuggestion[] {
  const out: CommandSuggestion[] = [];
  const add = (label: string, command: string): void => {
    if (!out.some((o) => o.command === command)) out.push({ label, command });
  };
  const has = (f: string): boolean => exists(path.join(folder, f));

  const pkgText = readText(path.join(folder, "package.json"));
  if (pkgText) {
    try {
      const scripts = JSON.parse(pkgText).scripts ?? {};
      const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lockb") || has("bun.lock") ? "bun" : "npm";
      for (const s of ["dev", "start", "serve", "build", "test", "lint"]) {
        if (s in scripts) add(s, pm === "npm" ? (s === "start" || s === "test" ? `npm ${s}` : `npm run ${s}`) : `${pm} ${s === "test" || s === "start" ? s : "run " + s}`);
      }
    } catch {
      /* ignore */
    }
  }
  if (has("docker-compose.yml") || has("docker-compose.yaml") || has("compose.yml") || has("compose.yaml")) add("docker compose up", "docker compose up");
  if (has("manage.py")) add("runserver", "python manage.py runserver");
  if (has("Cargo.toml")) { add("cargo run", "cargo run"); add("cargo test", "cargo test"); }
  if (has("go.mod")) { add("go run", "go run ."); add("go test", "go test ./..."); }
  if (has("pubspec.yaml")) { add("flutter run", "flutter run"); add("flutter test", "flutter test"); }
  if (has("gradlew")) add("gradle build", process.platform === "win32" ? "gradlew build" : "./gradlew build");
  if (has("pom.xml")) add("mvn test", "mvn test");
  if (has("platformio.ini")) add("pio run", "pio run");
  if (has("composer.json")) add("composer install", "composer install");
  try {
    if (fs.readdirSync(folder).some((e) => e.endsWith(".csproj") || e.endsWith(".sln"))) add("dotnet run", "dotnet run");
  } catch {
    /* ignore */
  }
  for (const f of ["train.py", "main.py", "app.py", "run.py"]) if (has(f)) add(f.replace(".py", ""), `python ${f}`);
  if (has("pytest.ini") || has("tests")) add("pytest", "pytest");

  const make = readText(path.join(folder, "Makefile"));
  if (make) {
    for (const t of ["run", "dev", "start", "test", "build"]) {
      if (new RegExp(`^${t}\\s*:`, "m").test(make)) add(`make ${t}`, `make ${t}`);
    }
  }
  return out;
}
