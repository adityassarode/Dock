import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { buildScanRoots, compareWithRegistered, FreshProject, KnownProject, RegisteredRef, scanForProjects, Unreadable } from "./core/discovery";
import { pathKey } from "./core/paths";
import { DockLocations } from "./locations";
import { log } from "./log";
import { ProjectStore } from "./store";
import { cfg, isLocal } from "./util";
import { pageHtml } from "./webviewHtml";

const tilde = (p: string): string => {
  const home = os.homedir();
  return p === home ? "~" : p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p;
};

interface Row {
  path: string;
  display: string;
  name: string;
  kind: string;
  source: string;
  viaSymlink: boolean;
  removedEarlier: boolean;
  nestedIn?: string;
  insideRegistered?: string;
}

/**
 * "Find Projects": looks for projects on this computer and shows three honest lists:
 * new projects (you can add them), projects already in Dock, and places Dock could not look at (with the reason).
 */
export class FindProjects {
  private panel: vscode.WebviewPanel | undefined;
  private abort = { aborted: false };
  private scanning = false;
  /** Folders the person chose for this session. */
  private extra: string[] = [];
  /** Only paths from the latest scan can be revealed. Only new projects can be added. */
  private revealable = new Set<string>();
  private offered = new Map<string, FreshProject>();

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly store: ProjectStore,
    private readonly locations: DockLocations,
    private readonly afterAdd: () => void,
  ) {}

  open(): void {
    if (this.panel) {
      this.panel.reveal(undefined, false);
      if (!this.scanning) void this.scan();
      return;
    }
    const panel = vscode.window.createWebviewPanel("dock.findProjects", "Find Projects", vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, "media")],
    });
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.ctx.extensionUri, "media", "icon.png");
    panel.webview.html = pageHtml(panel.webview, this.ctx.extensionUri, { title: "Find Projects", css: ["find/find.css"], scripts: ["find/find.js"], body: '<div id="app"></div>' });
    panel.webview.onDidReceiveMessage((m) => void this.onMessage(m as { t: string } & Record<string, unknown>));
    panel.onDidDispose(() => {
      this.abort.aborted = true;
      this.panel = undefined;
    });
  }

  private post(msg: unknown): void {
    void this.panel?.webview.postMessage(msg);
  }

  private registered(): RegisteredRef[] {
    return this.store.projects
      .filter((p) => isLocal(vscode.Uri.parse(p.uri)))
      .map((p) => ({ id: p.id, name: p.name, path: vscode.Uri.parse(p.uri).fsPath }));
  }

  private async onMessage(m: { t: string } & Record<string, unknown>): Promise<void> {
    try {
      switch (m.t) {
        case "ready":
        case "scan":
          return void (await this.scan());
        case "cancel":
          this.abort.aborted = true;
          return;
        case "chooseFolder": {
          const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: true, openLabel: "Scan this folder" });
          if (picked?.length) {
            for (const u of picked) if (!this.extra.some((e) => pathKey(e) === pathKey(u.fsPath))) this.extra.push(u.fsPath);
            await this.scan();
          }
          return;
        }
        case "reveal": {
          const p = String(m.path ?? "");
          if (p && this.revealable.has(p)) await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(p));
          return;
        }
        case "add":
          return void (await this.add(Array.isArray(m.paths) ? (m.paths as unknown[]).map(String) : []));
      }
    } catch (e) {
      log.error(`find projects (${m.t})`, e);
      this.post({ t: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  private async scan(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    this.abort = { aborted: false };
    const started = Date.now();
    this.post({ t: "scanning", folders: 0, projects: 0, current: "" });
    try {
      const registered = this.registered();
      const roots = buildScanRoots({
        home: os.homedir(),
        extra: this.extra,
        watched: cfg().get<string[]>("watchedRoots", []),
        dockLocations: this.locations.list().map((l) => l.path),
        registered: registered.map((r) => r.path),
        depth: Math.max(1, Math.min(6, cfg().get<number>("scanDepth", 3))),
      });
      let lastPost = 0;
      const res = await scanForProjects(
        roots.map((r) => ({ ...r, depth: r.depth })),
        {
          signal: this.abort,
          onProgress: (p) => {
            if (Date.now() - lastPost > 120) {
              lastPost = Date.now();
              this.post({ t: "scanning", folders: p.folders, projects: p.projects, current: tilde(p.current) });
            }
          },
        },
      );
      const removed = this.store.ignored.map((u) => vscode.Uri.parse(u)).filter(isLocal).map((u) => u.fsPath);
      const cmp = compareWithRegistered(res.projects, registered, removed);
      this.revealable = new Set([...cmp.fresh, ...cmp.already].map(f => f.shownPath));
      this.offered = new Map(cmp.fresh.map((f) => [f.shownPath, f]));
      const nestedName = (f: FreshProject): string | undefined => (f.nestedIn ? path.basename(f.nestedIn) : undefined);
      const row = (f: FreshProject | KnownProject): Row => ({
        path: f.shownPath,
        display: tilde(f.shownPath),
        name: f.name,
        kind: f.kind,
        source: f.source,
        viaSymlink: f.viaSymlink,
        removedEarlier: "removedEarlier" in f ? !!f.removedEarlier : false,
        nestedIn: nestedName(f as FreshProject),
        insideRegistered: "insideRegistered" in f ? f.insideRegistered : undefined,
      });
      this.post({
        t: "result",
        fresh: cmp.fresh.map(row),
        already: cmp.already.map((a) => ({ ...row(a), registeredName: a.registered.name })),
        unreadable: res.unreadable.map((u: Unreadable) => ({ path: tilde(u.path), reason: u.reason, code: u.code, where: u.where })),
        missingRoots: res.missingRoots.map(tilde),
        scanned: roots.filter((r) => res.scannedRoots.includes(r.path)).map((r) => ({ path: tilde(r.path), why: r.why })),
        folders: res.foldersVisited,
        truncated: res.truncated,
        cancelled: res.cancelled,
        seconds: Math.round((Date.now() - started) / 100) / 10,
      });
    } finally {
      this.scanning = false;
    }
  }

  private async add(paths: string[]): Promise<void> {
    const wanted = paths.map((p) => this.offered.get(p)).filter((f): f is FreshProject => !!f);
    if (wanted.length === 0) {
      this.post({ t: "added", paths: [], message: "Nothing to add. Scan again." });
      return;
    }
    const names = new Map(wanted.map((f) => [vscode.Uri.file(f.shownPath).toString(), f.name]));
    const added = await this.store.addMany(wanted.map((f) => vscode.Uri.file(f.shownPath)), { names });
    for (const f of wanted) this.offered.delete(f.shownPath);
    this.afterAdd();
    const message = `Added ${added.length} project${added.length === 1 ? "" : "s"} to Dock.`;
    vscode.window.setStatusBarMessage(message, 4000);
    this.post({ t: "added", paths: wanted.map((f) => f.shownPath), message });
  }
}
