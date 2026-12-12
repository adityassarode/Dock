import * as fs from "fs";
import * as path from "path";
import { HEAVY_DIRS } from "./detect";
import { listCommittable } from "./git";
import { inspectProject } from "./gitintel";
import { describeSecret, mask, SECRET_RULES } from "./secrets";
import { Finding } from "./types";

export { mask };

const SKIP_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz", ".tar", ".7z",
  ".pt", ".pth", ".ckpt", ".safetensors", ".onnx", ".gguf", ".bin", ".npy", ".npz", ".pkl",
  ".h5", ".parquet", ".mp4", ".mov", ".mp3", ".wav", ".woff", ".woff2", ".ttf", ".so", ".dll", ".exe",
]);
const SKIP_NAMES = new Set(["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "pixi.lock"]);
const WEIGHT_EXT = new Set([".pt", ".pth", ".ckpt", ".safetensors", ".onnx", ".gguf", ".h5", ".npy", ".npz", ".pkl", ".parquet", ".bin"]);
const MB = 1024 * 1024;

async function walkFallback(folder: string, cap = 5000): Promise<string[]> {
  const out: string[] = [];
  const queue = [""];
  while (queue.length && out.length < cap) {
    const rel = queue.shift() as string;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(path.join(folder, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!HEAVY_DIRS.has(e.name) || e.name === "data") queue.push(r);
      } else {
        out.push(r);
      }
      if (out.length >= cap) break;
    }
  }
  return out;
}

export async function runSafetyCheck(folder: string, opts: { largeMB: number }): Promise<{ findings: Finding[]; usedGit: boolean }> {
  const findings: Finding[] = [];
  const gitFiles = await listCommittable(folder);
  const usedGit = gitFiles !== undefined;
  const files = (gitFiles ?? (await walkFallback(folder))).slice(0, 30000);

  // 1) sensitive files (.env, private keys, credentials), asked of git itself
  const intel = await inspectProject(folder);
  for (const i of intel.issues) {
    if (!i.kind.startsWith("secret-")) continue;
    findings.push({
      severity: i.severity === "medium" ? "medium" : "high",
      title: i.title,
      detail: `${i.problem} ${i.action}`,
      file: i.files[0],
      fix: i.fix ? "gitignore-fix" : undefined,
      source: "intel",
    });
  }

  // 2) large files and model weights
  const largeBytes = opts.largeMB * MB;
  const stats: Array<{ f: string; size: number }> = [];
  for (const f of files.slice(0, 20000)) {
    try {
      const st = await fs.promises.stat(path.join(folder, f));
      if (st.isFile()) stats.push({ f, size: st.size });
    } catch {
      /* file removed */
    }
  }
  for (const { f, size } of stats) {
    const isWeight = WEIGHT_EXT.has(path.extname(f).toLowerCase());
    if (size >= 100 * MB) {
      findings.push({
        severity: "high",
        title: "File is too big for GitHub",
        detail: `It is ${(size / MB).toFixed(0)} MB. GitHub does not accept files over 100 MB. Use Git LFS, or add the file to .gitignore.`,
        file: f,
      });
    } else if (size >= largeBytes || (isWeight && size >= MB)) {
      findings.push({
        severity: "medium",
        title: isWeight ? "Model or data file would be saved in git" : "Large file would be saved in git",
        detail: `It is ${(size / MB).toFixed(1)} MB. Big files make a repository slow. Consider .gitignore or Git LFS.`,
        file: f,
      });
    }
  }

  // 3) secrets inside text files
  let scanned = 0;
  let hits = 0;
  for (const { f, size } of stats) {
    if (hits >= 50 || scanned >= 3000) break;
    const ext = path.extname(f).toLowerCase();
    const limit = ext === ".ipynb" ? 2 * MB : MB;
    if (SKIP_EXT.has(ext) || SKIP_NAMES.has(path.basename(f)) || size > limit) continue;
    let text: string;
    try {
      text = await fs.promises.readFile(path.join(folder, f), "utf8");
    } catch {
      continue;
    }
    scanned++;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length && hits < 50; i++) {
      const line = lines[i];
      if (line.length > 4000) continue;
      for (const rule of SECRET_RULES) {
        const m = line.match(rule.re);
        if (!m) continue;
        findings.push({
          severity: "high",
          title: `${rule.kind} written in code`,
          detail: `It looks like ${describeSecret(rule, m[0])}. Anyone who can read this file can use it. Move it to an environment variable, and make a new key if this one was ever shared.`,
          file: f,
          line: i + 1,
        });
        hits++;
        break;
      }
    }
  }

  if (!usedGit) {
    findings.push({
      severity: "info",
      title: "Git was not used for this check",
      detail: "This folder is not a git project, or git is not installed. Dock checked the files directly.",
    });
  }

  const order = { high: 0, medium: 1, info: 2 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { findings, usedGit };
}

/** Adds lines to a .gitignore text. Lines that are already there are skipped. */
export function gitignoreAppend(existing: string, lines: string[], comment = "Added by Dock"): string {
  const have = new Set(existing.split(/\r?\n/).map((l) => l.trim()));
  const missing = lines.filter((l) => !have.has(l));
  if (missing.length === 0) return existing;
  const base = existing.length && !existing.endsWith("\n") ? existing + "\n" : existing;
  return `${base}${base ? "\n" : ""}# ${comment}\n${missing.join("\n")}\n`;
}
