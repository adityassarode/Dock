import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

export const cfg = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration("dock");

export const isLocal = (uri: vscode.Uri): boolean => uri.scheme === "file";

/** Accepts a Uri, a tree node, or an Explorer argument and returns a Uri. */
export function toUri(arg: unknown): vscode.Uri | undefined {
  if (!arg) return undefined;
  if (arg instanceof vscode.Uri) return arg;
  const a = arg as { uri?: vscode.Uri; resourceUri?: vscode.Uri; folder?: { uri: vscode.Uri } };
  if (a.uri instanceof vscode.Uri) return a.uri;
  if (a.folder?.uri instanceof vscode.Uri) return a.folder.uri;
  if (a.resourceUri instanceof vscode.Uri) return a.resourceUri;
  return undefined;
}

export async function isDirectory(uri: vscode.Uri): Promise<boolean> {
  try {
    return ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory) !== 0;
  } catch {
    return false;
  }
}

export const parentOf = (uri: vscode.Uri): vscode.Uri => uri.with({ path: path.posix.dirname(uri.path) });

/** For a file, returns its folder. For a folder, returns the folder itself. */
export async function resolveDir(uri: vscode.Uri): Promise<vscode.Uri> {
  return (await isDirectory(uri)) ? uri : parentOf(uri);
}

export const baseName = (uri: vscode.Uri): string => path.posix.basename(uri.path) || uri.authority || "folder";

export function displayPath(uri: vscode.Uri): string {
  if (isLocal(uri)) {
    const home = os.homedir();
    const p = uri.fsPath;
    return p.startsWith(home) ? "~" + p.slice(home.length).replace(/\\/g, "/") : p;
  }
  return `${uri.scheme}:${uri.authority ? uri.authority + "" : ""}${uri.path}`;
}

export function relativeTime(iso?: string): string {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export const isInside = (child: string, parent: string): boolean => {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
};

export function debounce<T extends unknown[]>(fn: (...a: T) => void, ms: number): (...a: T) => void {
  let t: NodeJS.Timeout | undefined;
  return (...a: T) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
