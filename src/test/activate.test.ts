import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import Module = require("module");

// Starts the real extension (activate()) against a recording stand-in for the VS Code API.
// It cannot prove the buttons look right, but it catches a crash at start-up, a command declared in package.json
// that is never registered, and a registered command that is not declared.

// DOCK_ENTRY and DOCK_ROOT let the same test start a packaged build (for example the unzipped .vsix).
const root = process.env.DOCK_ROOT ?? path.resolve(__dirname, "..", "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const registered = new Map<string, (...a: unknown[]) => unknown>();
const serializers: string[] = [];
const treeViews: string[] = [];
const contexts: Array<[string, unknown]> = [];

/** Anything not listed answers with another stand-in, so unlisted APIs never crash start-up. */
function deep(name: string): any {
  const target = function () { /* callable */ };
  return new Proxy(target, {
    get(_t, prop) {
      if (prop === "then") return undefined;
      if (prop === Symbol.toPrimitive) return () => name;
      if (prop === "toString") return () => name;
      return deep(`${name}.${String(prop)}`);
    },
    apply: () => deep(`${name}()`),
    construct: () => deep(`new ${name}`),
  });
}

class FakeUri {
  constructor(readonly scheme: string, readonly path: string) {}
  get fsPath(): string { return this.path; }
  get authority(): string { return ""; }
  static file(p: string): FakeUri { return new FakeUri("file", p.replace(/\\/g, "/")); }
  static parse(s: string): FakeUri { const m = s.match(/^([a-z][\w+.-]*):\/\/[^/]*(\/.*)?$/i); return m ? new FakeUri(m[1], decodeURIComponent(m[2] ?? "/")) : new FakeUri("file", s); }
  static joinPath(u: FakeUri, ...p: string[]): FakeUri { return new FakeUri(u.scheme, path.posix.join(u.path, ...p)); }
  toString(): string { return `${this.scheme}://${encodeURI(this.path)}`; }
  with(): FakeUri { return this; }
}
class FakeEmitter { event = (): { dispose(): void } => ({ dispose() { /* nothing */ } }); fire(): void { /* nothing */ } dispose(): void { /* nothing */ } }
class FakeTreeItem { id?: string; label?: unknown; contextValue?: string; collapsibleState?: number; constructor(label: unknown, state?: number) { this.label = label; this.collapsibleState = state; } }
const disposable = { dispose(): void { /* nothing */ } };

const config = { get: (_k: string, d?: unknown): unknown => d, update: async (): Promise<void> => undefined, inspect: (): undefined => undefined };
const vscodeFake: Record<string, unknown> = {
  Uri: FakeUri,
  EventEmitter: FakeEmitter,
  TreeItem: FakeTreeItem,
  Disposable: class { constructor(readonly fn: () => void) {} dispose(): void { this.fn(); } static from(): typeof disposable { return disposable; } },
  ThemeIcon: class { constructor(readonly id: string) {} static File = {}; static Folder = {} },
  ThemeColor: class { constructor(readonly id: string) {} },
  MarkdownString: class { value = ""; appendMarkdown(): unknown { return this; } appendText(): unknown { return this; } },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  QuickPickItemKind: { Separator: -1, Default: 0 },
  FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
  ViewColumn: { Active: -1, Beside: -2 },
  ProgressLocation: { Window: 10, Notification: 15 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  commands: {
    registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => {
      assert.ok(!registered.has(id), `command ${id} is registered twice`);
      registered.set(id, fn);
      return disposable;
    },
    executeCommand: async (id: string, ...args: unknown[]): Promise<unknown> => { if (id === "setContext") contexts.push([String(args[0]), args[1]]); return undefined; },
    getCommands: async (): Promise<string[]> => [],
  },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: () => config,
    getWorkspaceFolder: () => undefined,
    fs: { stat: async () => { throw new Error("none"); }, readDirectory: async () => [], createDirectory: async () => undefined },
    onDidChangeWorkspaceFolders: () => disposable,
    onDidChangeConfiguration: () => disposable,
    onDidChangeTextDocument: () => disposable,
    onDidCloseTextDocument: () => disposable,
    registerTextDocumentContentProvider: () => disposable,
    onDidCreateFiles: () => disposable,
    onDidDeleteFiles: () => disposable,
    onDidRenameFiles: () => disposable,
  },
  languages: { createDiagnosticCollection: () => ({ ...disposable, set() { /* nothing */ }, clear() { /* nothing */ } }), registerCodeActionsProvider: () => disposable },
  window: {
    activeTextEditor: undefined,
    visibleTextEditors: [],
    tabGroups: { activeTabGroup: { activeTab: undefined } },
    createTreeView: (id: string) => { treeViews.push(id); return { ...disposable, selection: [], onDidChangeSelection: () => disposable, onDidExpandElement: () => disposable, onDidCollapseElement: () => disposable, onDidChangeVisibility: () => disposable, reveal: async () => undefined }; },
    createStatusBarItem: () => ({ ...disposable, show() { /* nothing */ }, hide() { /* nothing */ } }),
    createOutputChannel: () => ({ ...disposable, appendLine() { /* nothing */ }, show() { /* nothing */ } }),
    registerFileDecorationProvider: () => disposable,
    registerWebviewPanelSerializer: (type: string) => { serializers.push(type); return disposable; },
    onDidChangeWindowState: () => disposable,
    onDidChangeActiveTextEditor: () => disposable,
    onDidChangeVisibleTextEditors: () => disposable,
    onDidOpenTerminal: () => disposable,
    onDidCloseTerminal: () => disposable,
    setStatusBarMessage: () => disposable,
    showInformationMessage: async () => undefined,
    showWarningMessage: async () => undefined,
    showErrorMessage: async () => undefined,
    withProgress: async (_o: unknown, task: (p: unknown, c: unknown) => unknown) => task({ report() { /* nothing */ } }, {}),
    createTextEditorDecorationType: () => disposable,
  },
  env: { remoteName: undefined, shell: "bash", clipboard: { writeText: async () => undefined } },
  extensions: { getExtension: () => undefined },
  version: "1.88.0",
};

// A bundled build copies the module's own properties up front, so every name the source uses must exist on the fake.
const repoSrc = path.resolve(__dirname, "..");
function sourceNames(dir: string): Set<string> {
  const names = new Set<string>();
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "test") sourceNames(p).forEach((n) => names.add(n)); }
    else if (e.name.endsWith(".js")) for (const m of fs.readFileSync(p, "utf8").matchAll(/\bvscode(?:\d*)\.([A-Za-z]+)/g)) names.add(m[1]);
  }
  return names;
}
for (const n of sourceNames(repoSrc)) if (!(n in vscodeFake)) vscodeFake[n] = deep(`vscode.${n}`);

test("activate(): starts without a crash, and registers exactly the commands package.json declares", async () => {
  const real = (Module as unknown as { _load: (...a: unknown[]) => unknown })._load;
  (Module as unknown as { _load: unknown })._load = function (request: string, ...rest: unknown[]) {
    return request === "vscode" ? new Proxy(vscodeFake, { get: (t, p) => (p in t ? t[p as string] : deep(`vscode.${String(p)}`)) }) : real.call(this, request, ...rest);
  };
  const realTimeout = global.setTimeout;
  const realInterval = global.setInterval;
  // do not let the extension's own timers keep the test process alive
  (global as any).setTimeout = ((fn: () => void, ms?: number) => { const t = realTimeout(() => undefined, 0); t.unref?.(); void fn; void ms; return t; }) as typeof setTimeout;
  (global as any).setInterval = ((fn: () => void, ms?: number) => { const t = realInterval(() => undefined, 1e9); t.unref?.(); void fn; void ms; return t; }) as typeof setInterval;
  try {
    const ext = require(process.env.DOCK_ENTRY ?? "../extension") as { activate: (ctx: unknown) => Promise<void> | void };
    const mem = new Map<string, unknown>();
    const state = { get: (k: string, d?: unknown) => (mem.has(k) ? mem.get(k) : d), update: async (k: string, v: unknown) => void mem.set(k, v), keys: () => [...mem.keys()], setKeysForSync() { /* nothing */ } };
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), "dock-act-"));
    const ctx = { secrets: { onDidChange: () => disposable }, subscriptions: [] as unknown[], globalState: state, workspaceState: state, extensionUri: FakeUri.file(root), globalStorageUri: FakeUri.file(storage), storageUri: undefined, extensionPath: root, extension: { packageJSON: pkg, id: "adityassarode.dock" }, asAbsolutePath: (p: string) => path.join(root, p) };
    await ext.activate(ctx);

    const declared: string[] = pkg.contributes.commands.map((c: { command: string }) => c.command).sort();
    if (process.env.DOCK_ROOT) {
      const source = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8"));
      assert.equal(pkg.version, source.version);
      assert.deepEqual(pkg.contributes, source.contributes, "VSIX includes the current menus, views and commands");
    }
    assert.deepEqual([...registered.keys()].sort(), declared, "registered commands equal declared commands");
    for (const [id, fn] of registered) assert.equal(typeof fn, "function", id);
    assert.deepEqual(treeViews.sort(), pkg.contributes.views.dock.map((v: { id: string }) => v.id).sort());
    assert.ok(ctx.subscriptions.length > 20, "disposables are tracked so deactivate cleans up");
  } finally {
    (Module as unknown as { _load: unknown })._load = real;
    global.setTimeout = realTimeout;
    global.setInterval = realInterval;
  }
});
