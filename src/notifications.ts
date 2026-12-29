import * as path from "path";
import * as vscode from "vscode";
import { AttentionService } from "./attention";
import { applyGitignoreFix, GitIssue } from "./core/gitintel";
import { buildNotes, countNotes, Note, severityOf } from "./core/notes";
import { DockProject } from "./core/types";
import { log } from "./log";
import { ProjectsTree } from "./projectsTree";
import { SafetyDiagnostics } from "./safetyView";
import { ProjectStore } from "./store";
import { isLocal } from "./util";
import { pageHtml } from "./webviewHtml";

/** The list behind the bell button. It says in plain words what is wrong, and takes you there. */
export class NotificationService {
  /** Set by the extension after everything is created. */
  relink: (p: DockProject) => Promise<void> = async () => undefined;

  recheck: (p: DockProject) => Promise<void> = async () => undefined;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly store: ProjectStore,
    private readonly attention: AttentionService,
    private readonly safety: SafetyDiagnostics,
    private readonly tree: ProjectsTree,
  ) {}

  /** Every note for every project, without the ones you hid. */
  collect(includeHidden = false): Note[] {
    const out: Note[] = [];
    for (const p of this.store.projects) {
      const st = this.attention.stateOf(p);
      const notes = buildNotes({
        project: { id: p.id, name: p.name, missing: p.missing },
        git: st.status,
        intel: st.intel,
        deep: isLocal(vscode.Uri.parse(p.uri)) ? this.safety.deepFor(p.id) : undefined,
      });
      out.push(...notes.filter((n) => includeHidden || !this.store.isDismissed(n.id)));
    }
    const rank = { problem: 0, info: 1, ok: 2 } as const;
    const sev = { critical: 0, high: 1, medium: 2, info: 3 } as const;
    return out.sort((a, b) => rank[a.level] - rank[b.level] || sev[severityOf(a)] - sev[severityOf(b)]);
  }

  counts(): { problems: number; info: number } {
    return countNotes(this.collect());
  }

  private panel?: vscode.WebviewPanel;
  private busy = false;
  private message = "";
  private resetView = false;
  private displayed = new Map<string, Note>();

  show(): void {
    this.resetView = true;
    if (this.panel) {
      this.panel.reveal();
    } else {
      const panel = (this.panel = vscode.window.createWebviewPanel(
        "dock.notifications",
        "Dock Notifications",
        vscode.ViewColumn.Active,
        {
          enableScripts: true,
          localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, "media", "notifications")],
        },
      ));
      panel.iconPath = vscode.Uri.joinPath(this.ctx.extensionUri, "media", "icon.png");
      const update = () => this.render();
      const listeners = [
        this.store.onDidChange(update),
        this.attention.onDidChange(update),
        this.safety.onDidChange(update),
        panel.webview.onDidReceiveMessage((m) => void this.receive(m)),
      ];
      panel.onDidDispose(() => {
        listeners.forEach((l) => l.dispose());
        this.displayed.clear();
        this.panel = undefined;
      });
      panel.webview.html = pageHtml(panel.webview, this.ctx.extensionUri, {
        title: "Dock Notifications",
        body: '<main id="app"></main>',
        css: ["notifications/style.css"],
        scripts: ["notifications/main.js"],
      });
    }
    void this.receive({ t: "open" });
  }

  private render() {
    if (!this.panel?.visible) return;
    const notes = this.collect(true);
    this.displayed = new Map(notes.map((n) => [n.id, n]));
    const items = notes.map((n) => ({
      id: n.id,
      projectId: n.projectId,
      project: n.projectName,
      title: n.title,
      severity: n.level === "ok" ? "ok" : severityOf(n),
      hidden: this.store.isDismissed(n.id),
      file: n.file,
      line: n.line,
      go: n.go,
      detail: n.detail,
      files: n.issue?.files,
      steps: n.issue?.steps,
      action: n.issue?.action,
      rule: n.issue?.rule,
      fix: n.issue?.fix,
      untrack: n.issue?.untrack,
    }));
    void this.panel.webview.postMessage({
      t: "data",
      resetView: this.resetView,
      items,
      projects: this.store.projects.length,
      trusted: vscode.workspace.isTrusted,
      busy: this.busy,
      message: this.message,
    });
    this.resetView = false;
  }

  private async receive(m: { t: string; id?: string }): Promise<void> {
    if (!m || typeof m.t !== "string") return;
    if (m.t === "ready") return this.render();
    if (this.busy) return;
    const n = typeof m.id === "string" ? this.displayed.get(m.id) : undefined;
    this.busy = true;
    this.message = "";
    this.render();
    try {
      switch (m.t) {
        case "open":
        case "refresh": {
          const manual = m.t === "refresh";
          if (manual) await this.store.checkMissing();
          const summary = await this.attention.refresh(true, manual);
          if (manual && vscode.workspace.isTrusted) {
            for (const p of this.store.projects) {
              if (!p.missing && this.safety.deepFor(p.id) !== undefined) await this.recheck(p);
            }
          }
          if (summary.failed.length) this.message = "Some projects could not be checked. See the Dock log.";
          else if (!manual && !this.attention.enabled)
            this.message = "Automatic checks are off. Select Refresh to check now.";
          else if (manual) this.message = "Refresh complete.";
          return;
        }
        case "find":
          await vscode.commands.executeCommand("dock.findProjects");
          return;
        case "reset":
          await this.store.resetDismissed();
          return;
      }
      if (!n || !this.store.byId(n.projectId)) return;
      if (this.store.isDismissed(n.id)) {
        if (m.t === "restore") await this.store.restoreDismissed(n.id);
        return;
      }
      if (m.t === "dismiss" && n.level !== "ok") {
        await this.store.dismiss(n.id);
        this.message = "Dismissed. You can restore this notification under Hidden.";
      } else if (m.t === "go") await this.go(n);
      else if (m.t === "fix" && n.fix === "gitignore" && vscode.workspace.isTrusted) await this.fix(n);
      else if ((m.t === "copy" || m.t === "prepare") && n.issue?.untrack?.length) {
        const commands = n.issue.untrack;
        if (commands.some((s) => /[\r\n\0]/.test(s))) return;
        if (m.t === "copy") {
          await vscode.env.clipboard.writeText(commands.join("\n"));
          this.message = "Untrack command copied.";
        } else if (vscode.workspace.isTrusted) {
          const p = this.store.byId(n.projectId);
          if (!p) return;
          const term = vscode.window.createTerminal({ name: "Dock: untrack", cwd: vscode.Uri.parse(p.uri).fsPath });
          term.show();
          term.sendText(commands.join(" && "), false);
          this.message = "Command prepared. Review it before pressing Enter.";
        }
      }
    } catch (e) {
      log.error("notification action", e);
      this.message = "Dock could not complete this action. See the Dock log for details.";
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /** Takes you to the problem: the exact file and line, or the project in the Dock list. */
  async go(note: Note): Promise<void> {
    const p = this.store.byId(note.projectId);
    if (!p) return;
    if (note.go === "relink") return this.relink(p);
    await vscode.commands.executeCommand("dock.projects.focus");
    await this.tree.reveal(p.id);
    if (note.go !== "file" || !note.file) return;
    const uri = vscode.Uri.joinPath(vscode.Uri.parse(p.uri), note.file);
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const line = Math.max(0, Math.min((note.line ?? 1) - 1, doc.lineCount - 1));
      await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line, 0, line, 0), preview: true });
    } catch {
      vscode.window.showWarningMessage(`Cannot open ${note.file}. It may have been moved or deleted.`);
    }
  }

  /** Does the safe fix for a note. */
  async fix(note: Note): Promise<void> {
    const p = this.store.byId(note.projectId);
    if (!p || !note.fix) return;
    if (note.fix === "relink") return this.relink(p);
    if (note.fix === "gitignore" && note.issue) await this.applyIssueFix(p, note.issue);
  }

  /** Adds the lines to .gitignore, asks git whether it worked, and says so honestly. */
  private async applyIssueFix(p: DockProject, issue: GitIssue): Promise<void> {
    const folder = vscode.Uri.parse(p.uri).fsPath;
    // The note may be old. Look again, so Dock only fixes what is still wrong.
    const fresh = await this.attention.intelFor(p);
    const current = fresh?.issues.find((i) => i.id === issue.id);
    if (!current) {
      vscode.window.setStatusBarMessage("That is already fixed.", 4000);
      return;
    }
    if (JSON.stringify(current.fix) !== JSON.stringify(issue.fix)) {
      this.message = "The proposed rules changed. Review them again before applying.";
      return;
    }
    const out = await applyGitignoreFix(folder, current);
    if (out.ok && this.safety.deepFor(p.id) !== undefined && vscode.workspace.isTrusted) await this.recheck(p);
    else await this.attention.refreshOne(p);
    if (!out.ok) {
      vscode.window.showErrorMessage(out.message);
    } else {
      const notice =
        out.verified === false
          ? vscode.window.showWarningMessage(out.message, "Open .gitignore")
          : vscode.window.showInformationMessage(out.message, "Open .gitignore");
      void notice.then((pick) => {
        if (pick) void vscode.window.showTextDocument(vscode.Uri.file(out.target));
      });
    }
  }

  /** Quick Fix from the Problems panel: fixes the Git problem for one file. */
  async fixForFile(file: vscode.Uri): Promise<void> {
    const p = this.store.projects.find((x) => {
      const u = vscode.Uri.parse(x.uri);
      if (!isLocal(u)) return false;
      const rel = path.relative(u.fsPath, file.fsPath);
      return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
    });
    if (!p) {
      vscode.window.showInformationMessage("This file is not inside a project in Dock.");
      return;
    }
    const rel = path.relative(vscode.Uri.parse(p.uri).fsPath, file.fsPath).split(path.sep).join("/");
    const fresh = await this.attention.intelFor(p);
    const issue = fresh?.issues.find((i) => i.fix && i.files.includes(rel));
    if (!issue) {
      vscode.window.setStatusBarMessage("Git does not see a problem with this file now.", 4000);
      if (this.safety.deepFor(p.id) !== undefined && vscode.workspace.isTrusted) await this.recheck(p);
      return;
    }
    await this.applyIssueFix(p, issue);
  }
}
