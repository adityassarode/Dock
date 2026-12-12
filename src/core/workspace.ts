import * as os from "os";
import * as path from "path";
import { pathKey } from "./paths";

// ---------------------------------------------------------------- where new files and folders go

/** `~` and `~/x` mean the home folder. */
const withHome = (p: string, home: string): string => (p === "~" ? home : /^~[\\/]/.test(p) ? path.join(home, p.slice(2)) : p);

export const DEFAULT_FOLDER_NAME = "Dock";

/** `Documents/Dock` inside the home folder. */
export const defaultWorkspaceLocation = (home: string = os.homedir()): string => path.join(home, "Documents", DEFAULT_FOLDER_NAME);

export interface LocationSettings {
  /** The chosen default. Empty means "not chosen yet": Documents/Dock is used. */
  defaultLocation: string;
  additional: string[];
}

export interface ResolvedLocation {
  path: string;
  isDefault: boolean;
  /** True when the person never chose it and Documents/Dock is simply the recommendation. */
  isRecommended: boolean;
}

/** The default first, then the additional ones. Duplicates (including the same folder written differently) are removed. */
export function resolveLocations(s: LocationSettings, home: string = os.homedir()): ResolvedLocation[] {
  const out: ResolvedLocation[] = [];
  const seen = new Set<string>();
  const push = (raw: string, isDefault: boolean, isRecommended: boolean): void => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const abs = path.resolve(withHome(trimmed, home));
    const k = pathKey(abs);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ path: abs, isDefault, isRecommended });
  };
  const chosen = s.defaultLocation.trim();
  push(chosen || defaultWorkspaceLocation(home), true, !chosen);
  for (const a of s.additional) push(a, false, false);
  return out;
}

export type LocationCheck = { ok: true; path: string } | { ok: false; reason: string };

/** A location must be an absolute folder path that is not a whole drive. */
export function checkLocation(input: string, home: string = os.homedir()): LocationCheck {
  const t = input.trim();
  if (!t) return { ok: false, reason: "Choose a folder." };
  const abs = path.resolve(withHome(t, home));
  if (!path.isAbsolute(abs)) return { ok: false, reason: "Use a full folder path." };
  if (path.dirname(abs) === abs) return { ok: false, reason: "Pick a folder, not a whole drive." };
  if (abs.split(path.sep).includes(".git")) return { ok: false, reason: "Do not use a folder inside .git." };
  return { ok: true, path: abs };
}

// ---------------------------------------------------------------- what a create request points at

export type CreateTarget = "clicked-item" | "dock-location";

/**
 * Decides where New File and New Folder go.
 * A project, folder or file the person right-clicked (or used the small button on) means "there".
 * Anything else means the Dock workspace location (Documents/Dock unless changed): the buttons at the top of Dock,
 * the command palette, and the blank row. What happens to be selected in the list does not matter.
 */
export function createTarget(arg: unknown): CreateTarget {
  if (!arg || typeof arg !== "object") return "dock-location";
  const a = arg as { kind?: unknown; project?: unknown; uri?: unknown; scheme?: unknown; fsPath?: unknown };
  if (a.kind === "project" && a.project) return "clicked-item";
  if (a.kind === "file" && a.uri) return "clicked-item";
  if (a.kind === undefined && typeof a.scheme === "string" && typeof a.fsPath === "string") return "clicked-item"; // a plain Uri, for example from the Explorer
  return "dock-location";
}

// ---------------------------------------------------------------- names

const WIN_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const WIN_BAD_CHARS = /[<>:"|?*\u0000-\u001f]/;
const POSIX_BAD_CHARS = /[\u0000]/;

export interface NameCheck {
  /** A short problem, or undefined when the name is fine. */
  error?: string;
  /** The name split into folders. The last one is the file or folder to create. */
  segments: string[];
}

export interface NameOptions {
  platform?: NodeJS.Platform;
  /** Full path of the folder the item is created in. Used to check the total length on Windows. */
  destination?: string;
}

/** Checks a file or folder name typed by the person. `a/b/c.txt` is allowed and creates the folders `a` and `b`. */
export function validateEntryName(input: string, kind: "file" | "folder", opts: NameOptions = {}): NameCheck {
  const platform = opts.platform ?? process.platform;
  const win = platform === "win32";
  let name = input.trim();
  if (!name) return { error: `Enter a ${kind} name.`, segments: [] };
  if (/^[\\/]/.test(name) || /^[A-Za-z]:[\\/]/.test(name) || (win && /^[A-Za-z]:/.test(name))) return { error: "Type a name, not a full path. Dock creates it in the folder shown above.", segments: [] };
  if (name.includes("\\")) return { error: "Use / to put it inside a folder, for example docs/notes.md.", segments: [] };
  if (kind === "folder") name = name.replace(/\/+$/, "");
  const segments = name.split("/");
  for (const seg of segments) {
    if (seg === "") return { error: "A name cannot be empty. Remove the extra /.", segments };
    if (seg === "." || seg === "..") return { error: "A name cannot be . or .. because that would leave the folder.", segments };
    if (Buffer.byteLength(seg, "utf8") > 255) return { error: "That name is too long. Keep each name under 255 characters.", segments };
    if ((win ? WIN_BAD_CHARS : POSIX_BAD_CHARS).test(seg)) {
      const bad = seg.match(win ? WIN_BAD_CHARS : POSIX_BAD_CHARS)?.[0] ?? "";
      return { error: win ? `A name cannot contain ${bad.trim() ? `“${bad}”` : "control characters"}. Windows does not allow < > : " | ? *.` : "A name cannot contain a null character.", segments };
    }
    if (win) {
      if (/[. ]$/.test(seg)) return { error: "On Windows a name cannot end with a dot or a space.", segments };
      if (WIN_RESERVED.test(seg)) return { error: `“${seg}” is a reserved name on Windows. Pick another.`, segments };
    }
  }
  if (win && opts.destination && opts.destination.length + 1 + name.length > 259) {
    return { error: "The full path would be too long for Windows. Use a shorter name or a shorter location.", segments };
  }
  return { segments };
}

/** Names that are normally written without an extension. */
const EXTENSIONLESS = new Set(["dockerfile", "makefile", "license", "licence", "readme", "procfile", "gemfile", "rakefile", "jenkinsfile", "vagrantfile", "brewfile", "codeowners", "changelog", "authors", "notice", "cname"]);

/** True when a new file name has no extension and is not a normal extension-less name, so Dock should ask for one. */
export function needsExtension(name: string): boolean {
  const last = name.split("/").pop() ?? "";
  if (!last) return false;
  if (last.startsWith(".") && last.indexOf(".", 1) === -1) return false; // .env, .gitignore
  if (last.includes(".")) return false;
  return !EXTENSIONLESS.has(last.toLowerCase());
}

export const COMMON_EXTENSIONS: ReadonlyArray<{ ext: string; label: string }> = [
  { ext: ".txt", label: "Plain text" },
  { ext: ".md", label: "Markdown" },
  { ext: ".py", label: "Python" },
  { ext: ".js", label: "JavaScript" },
  { ext: ".ts", label: "TypeScript" },
  { ext: ".json", label: "JSON" },
  { ext: ".html", label: "HTML" },
  { ext: ".css", label: "CSS" },
  { ext: ".yaml", label: "YAML" },
  { ext: ".sh", label: "Shell script" },
];

const BINARY_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".pdf", ".zip", ".gz", ".tar", ".7z", ".exe", ".dll", ".so", ".mp3", ".mp4", ".mov", ".wav", ".woff", ".woff2", ".ttf", ".docx", ".xlsx", ".pptx"]);
/** An empty file of these types cannot be shown in the text editor, so Dock does not try to open it. */
export const opensAsText = (name: string): boolean => !BINARY_EXT.has(path.extname(name).toLowerCase());

/** Case-insensitive name collision check inside one folder, because Windows and macOS treat Notes.md and notes.md as the same file. */
export function collidesWith(existingNames: Iterable<string>, name: string): string | undefined {
  const want = name.toLowerCase();
  for (const n of existingNames) if (n.toLowerCase() === want) return n;
  return undefined;
}
