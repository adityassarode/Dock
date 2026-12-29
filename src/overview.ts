import * as vscode from "vscode";
import { AttentionService } from "./attention";
import { compareReports, readReport } from "./core/evaluations";
import { Ops } from "./ops";
import { Runtime } from "./runtime";
import { ProjectStore } from "./store";
import { TerminalService } from "./terminals";
import { displayPath, isLocal } from "./util";
import { pageHtml } from "./webviewHtml";
import { WorkContext } from "./workContext";

type Tab = "projects" | "services" | "agents" | "evaluations";

export class Overview {
  private panel?: vscode.WebviewPanel;
  private tab: Tab = "projects";
  private comparison?: ReturnType<typeof compareReports>;

  constructor(
    private ctx: vscode.ExtensionContext,
    private store: ProjectStore,
    private ops: Ops,
    private work: WorkContext,
    private runtime: Runtime,
    private terminals: TerminalService,
    private attention: AttentionService,
  ) {
    const update = () => this.refresh();
    ctx.subscriptions.push(store.onDidChange(update), attention.onDidChange(update), runtime.onChange(update));
  }

  open(tab: Tab = "projects") {
    this.tab = tab;
    if (this.panel) {
      this.panel.reveal();
      this.refresh(true);
      return;
    }
    const panel = (this.panel = vscode.window.createWebviewPanel(
      "dock.overview",
      "Dock Overview",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, "media", "overview")],
      },
    ));
    panel.iconPath = vscode.Uri.joinPath(this.ctx.extensionUri, "media", "icon.png");
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.comparison = undefined;
    });
    panel.webview.onDidReceiveMessage((m) => {
      void this.action(m).catch(() =>
        vscode.window.showErrorMessage("Dock could not complete this action. Check the project and try again."),
      );
    });
    panel.webview.html = pageHtml(panel.webview, this.ctx.extensionUri, {
      title: "Dock Overview",
      body: '<main id="app"></main>',
      css: ["overview/style.css"],
      scripts: ["overview/main.js"],
    });
  }

  private refresh(navigate = false) {
    if (!this.panel?.visible) return;
    const current = this.store.current()?.id;
    const projects = this.store.projects.map((p) => {
      const { branch, status } = this.attention.stateOf(p);
      return {
        id: p.id,
        name: p.name,
        note: p.note,
        kind: p.kind,
        branch,
        status,
        missing: p.missing,
        current: current === p.id,
        path: displayPath(vscode.Uri.parse(p.uri)),
        pause: this.store.pauseFor(p.id, branch),
        terminal: this.terminals.hasTerminal(p.id),
      };
    });
    void this.panel.webview.postMessage({
      t: "data",
      projects,
      tab: navigate ? this.tab : undefined,
      sets: this.store.sets.map((s) => ({ id: s.id, name: s.name, count: s.projectIds.length })),
      trusted: vscode.workspace.isTrusted,
      ...this.runtime.snapshot(),
    });
    if (navigate) void this.panel.webview.postMessage({ t: "report", report: this.comparison });
  }

  private async compare() {
    const pick = async (title: string) => {
      const file = (
        await vscode.window.showOpenDialog({ title, openLabel: title, filters: { JSON: ["json"] }, canSelectMany: false })
      )?.[0];
      if (!file) return;
      if (!isLocal(file)) throw new Error("Choose a local JSON file.");
      return readReport(file.fsPath);
    };
    try {
      const baseline = await pick("Choose baseline report");
      if (!baseline) return;
      const candidate = await pick("Choose candidate report");
      if (!candidate) return;
      this.comparison = compareReports(baseline, candidate);
      void this.panel?.webview.postMessage({ t: "report", report: this.comparison });
    } catch (e) {
      void vscode.window.showErrorMessage(e instanceof Error ? e.message : "Could not read these reports.");
    }
  }

  private async action(m: { t: string; id?: string }) {
    if (!m || typeof m.t !== "string") return;
    const id = typeof m.id === "string" ? m.id : "";
    switch (m.t) {
      case "ready":
        return this.refresh(true);
      case "tab":
        if (id === "services" || id === "projects" || id === "agents" || id === "evaluations") this.tab = id;
        return;
      case "find":
        return this.ops.findProjects();
      case "refresh":
        await this.store.checkMissing();
        await this.attention.refresh(true, true);
        return this.refresh();
      case "compare":
        return this.compare();
      case "clearReport":
        this.comparison = undefined;
        return this.panel?.webview.postMessage({ t: "report" });
      case "configure":
        return this.runtime.configure();
      case "check":
        return this.runtime.inspect(true);
      case "ports":
        return this.runtime.inspect(false);
      case "terminal":
        return this.runtime.reveal(id);
      case "openSet":
      case "startSet": {
        const set = this.store.setById(id);
        if (set && m.t === "openSet") await this.ops.openSet(set, "newWindow");
        else if (set) await this.runtime.startSet(set);
        return;
      }
    }
    const p = this.store.byId(id);
    if (!p) return;
    switch (m.t) {
      case "relink":
        return this.ops.relink(p);
      case "open":
        return this.ops.open(p);
      case "resume":
        return this.work.resume(p);
      case "pause":
        return this.work.pause(p);
      case "changes":
        return this.work.changes(p);
      case "handoff":
        return this.work.handoff(p);
      case "clear":
        return this.work.clear(p);
    }
  }
}
