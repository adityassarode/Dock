import * as fs from "fs";
import * as path from "path";
import { isGitRepo, isIgnored } from "./git";
import { measure } from "./perf";

export interface Cleanable {
  /** Path of the folder inside the project, for example "node_modules" or "web/node_modules". */
  rel: string;
  bytes: number;
  files: number;
  capped: boolean;
}

// These can always be made again with the project's own tool, so deleting them is safe.
const REBUILDABLE = new Set([
  "node_modules", "__pycache__", ".next", ".nuxt", ".gradle", ".dart_tool", ".pytest_cache",
  ".mypy_cache", ".tox", ".parcel-cache", ".turbo", ".svelte-kit",
]);
// These are only safe when git ignores them, because then they are generated files.
const ONLY_IF_IGNORED = new Set(["dist", "build", "out", "coverage", "target"]);
const NESTED = ["packages", "apps", "libs", "services"];

async function candidates(folder: string, base: string): Promise<string[]> {
  const out: string[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = await fs.promises.readdir(path.join(folder, base), { withFileTypes: true });
  } catch {
    return out;
  }
  const git = isGitRepo(folder);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    const abs = path.join(folder, rel);
    if (REBUILDABLE.has(e.name)) out.push(rel);
    else if ((e.name === ".venv" || e.name === "venv") && fs.existsSync(path.join(abs, "pyvenv.cfg"))) out.push(rel);
    else if (ONLY_IF_IGNORED.has(e.name) && git && (await isIgnored(folder, rel)) === true) {
      if (e.name !== "target" || fs.existsSync(path.join(folder, base, "Cargo.toml"))) out.push(rel);
    }
  }
  return out;
}

/** Finds folders in a project that can be deleted and rebuilt later. Never touches source files. */
export async function findCleanable(folder: string): Promise<Cleanable[]> {
  const rels = await candidates(folder, "");
  for (const n of NESTED) rels.push(...(await candidates(folder, n)));
  // Packages inside a monorepo have their own node_modules.
  for (const n of NESTED) {
    let kids: fs.Dirent[] = [];
    try {
      kids = await fs.promises.readdir(path.join(folder, n), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const k of kids) if (k.isDirectory() && !REBUILDABLE.has(k.name)) rels.push(...(await candidates(folder, `${n}/${k.name}`)));
  }
  const unique = Array.from(new Set(rels));
  const out: Cleanable[] = [];
  for (const rel of unique) {
    const m = await measure(path.join(folder, rel), 20000);
    if (m.files > 0 || m.capped) out.push({ rel, ...m });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}
