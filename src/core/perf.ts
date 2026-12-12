import * as fs from "fs";
import * as path from "path";
import { HeavyFolder } from "./types";

const CANDIDATES = new Set([
  "data", "datasets", "dataset", "checkpoints", "checkpoint", "ckpt", "models", "weights",
  "runs", "wandb", "mlruns", "outputs", "output", "logs", "lightning_logs", ".venv", "venv",
  "node_modules", "__pycache__", ".cache", ".pixi", ".tox", "build", "dist", ".next", "target",
]);

export async function measure(dir: string, maxEntries: number): Promise<{ bytes: number; files: number; capped: boolean }> {
  let bytes = 0;
  let files = 0;
  let seen = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++seen > maxEntries) return { bytes, files, capped: true };
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        stack.push(p);
      } else {
        files++;
        try {
          bytes += (await fs.promises.stat(p)).size;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return { bytes, files, capped: false };
}

export async function findHeavyFolders(folder: string): Promise<HeavyFolder[]> {
  const result: HeavyFolder[] = [];
  const hasCargo = fs.existsSync(path.join(folder, "Cargo.toml"));
  const check = async (rel: string): Promise<void> => {
    const name = path.basename(rel).toLowerCase();
    if (!CANDIDATES.has(name)) return;
    if (name === "target" && !hasCargo) return;
    const m = await measure(path.join(folder, rel), 20000);
    if (m.capped || m.files > 200 || m.bytes > 50 * 1024 * 1024) {
      result.push({ rel: rel.replace(/\\/g, "/"), ...m });
    }
  };

  let top: fs.Dirent[] = [];
  try {
    top = await fs.promises.readdir(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of top) {
    if (!e.isDirectory()) continue;
    await check(e.name);
    if (["src", "notebooks", "ml", "app"].includes(e.name)) {
      try {
        for (const s of await fs.promises.readdir(path.join(folder, e.name), { withFileTypes: true })) {
          if (s.isDirectory()) await check(path.join(e.name, s.name));
        }
      } catch {
        /* ignore */
      }
    }
  }
  return result.sort((a, b) => b.bytes - a.bytes);
}

export function excludePatterns(rels: string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const r of rels) out[`**/${r}/**`] = true;
  return out;
}

export const formatBytes = (n: number): string => {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
};
