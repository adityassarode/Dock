import * as os from "os";
import * as path from "path";

export interface ImportedProject {
  name: string;
  path: string;
}

/** Reads the projects.json file of the "Project Manager" extension. */
export function parseProjectManager(json: string, home = os.homedir()): ImportedProject[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: ImportedProject[] = [];
  for (const item of data as Array<Record<string, unknown>>) {
    const raw = typeof item?.rootPath === "string" ? item.rootPath : "";
    if (!raw || item.enabled === false) continue;
    let p = raw.replace(/^\$home(?=[\\/]|$)/i, home).replace(/^~(?=[\\/]|$)/, home);
    p = path.normalize(p);
    out.push({ name: typeof item.name === "string" && item.name ? item.name : path.basename(p), path: p });
  }
  return out;
}

const APPS = ["Code", "Code - Insiders", "VSCodium", "Cursor", "Windsurf"];

/** Where Project Manager keeps its list on each system. */
export function projectManagerFiles(platform: NodeJS.Platform, home: string, appData?: string): string[] {
  const tail = path.join("User", "globalStorage", "alefragnani.project-manager", "projects.json");
  return APPS.map((app) => {
    if (platform === "win32") return path.join(appData ?? path.join(home, "AppData", "Roaming"), app, tail);
    if (platform === "darwin") return path.join(home, "Library", "Application Support", app, tail);
    return path.join(home, ".config", app, tail);
  });
}
