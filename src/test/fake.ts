import * as path from "path";
import Module = require("module");

// A small fake of the parts of the vscode API that Dock uses. It lets us test logic without VS Code.
export class Uri {
  constructor(public scheme: string, public authority: string, public path: string) {}
  static file(p: string): Uri { return new Uri("file", "", p.startsWith("/") ? p : "/" + p); }
  static parse(s: string): Uri {
    const m = s.match(/^([a-z][\w+.-]*):(?:\/\/([^/]*))?(\/.*)?$/i);
    if (!m) throw new Error("bad uri " + s);
    return new Uri(m[1], m[2] ?? "", decodeURIComponent(m[3] ?? ""));
  }
  static joinPath(u: Uri, ...segs: string[]): Uri { return new Uri(u.scheme, u.authority, path.posix.join(u.path, ...segs)); }
  get fsPath(): string { return this.path; }
  with(c: Partial<Uri>): Uri { return new Uri(c.scheme ?? this.scheme, c.authority ?? this.authority, c.path ?? this.path); }
  toString(): string { return `${this.scheme}://${this.authority}${encodeURI(this.path)}`; }
}
export class EventEmitter<T> {
  private ls: Array<(e: T) => void> = [];
  event = (l: (e: T) => void): { dispose(): void } => { this.ls.push(l); return { dispose() {} }; };
  fire(e?: T): void { this.ls.forEach((l) => l(e as T)); }
}
export class TreeItem { constructor(public label?: unknown, public collapsibleState?: number) {} }
class ThemeIcon { constructor(public id: string) {} }
class MarkdownString {
  value = "";
  constructor(v?: string) { this.value = v ?? ""; }
  appendMarkdown(t: string): this { this.value += t; return this; }
  appendText(t: string): this { this.value += t; return this; }
}
class ThemeColor { constructor(public id: string) {} }
class DataTransferItem { constructor(public value: unknown) {} }

export type Folder = { uri: Uri; name: string; index: number };
export const calls: Array<{ start: number; del: number; add: Array<{ uri: Uri; name?: string }> }> = [];
export const fake: any = {
  commands: {},
  env: { clipboard: { writeText: async () => undefined } },
  Uri, EventEmitter, TreeItem, ThemeColor, MarkdownString, DataTransferItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  settings: {} as Record<string, unknown>,
  dirListing: {} as Record<string, Array<[string, number]>>,
  edits: [] as unknown[],
  FileType: { Directory: 2, File: 1 },
  workspace: {
    workspaceFolders: [] as Folder[],
    updateWorkspaceFolders(start: number, del: number, ...add: Array<{ uri: Uri; name?: string }>): boolean { calls.push({ start, del, add }); return true; },
    getConfiguration: () => ({ get: (k: string, d: unknown) => (fake.settings[k] !== undefined ? fake.settings[k] : d) }),
    fs: { stat: async () => ({ type: 2 }), readDirectory: async (u: Uri) => (fake.dirListing[u.path] ?? []) },
    applyEdit: async (e: unknown) => { fake.edits.push(e); return true; },
  },
  window: { showInformationMessage: () => undefined, showWarningMessage: async () => "Move" },
  WorkspaceEdit: class { moves: Array<[Uri, Uri]> = []; renameFile(a: Uri, b: Uri) { this.moves.push([a, b]); } },
  ThemeIcon: Object.assign(ThemeIcon, { Folder: new ThemeIcon("folder"), File: new ThemeIcon("file") }),
};
export const M = Module as unknown as { _load: (req: string, ...a: unknown[]) => unknown };
const origLoad = M._load;
M._load = function (req: string, ...rest: unknown[]): unknown {
  return req === "vscode" ? fake : origLoad.call(this, req, ...rest);
};


export function makeCtx(initial: Record<string, unknown> = {}): any {
  const data = new Map<string, unknown>(Object.entries(initial));
  return { globalState: { get: (k: string) => data.get(k), update: async (k: string, v: unknown) => { data.set(k, v); } } };
}
