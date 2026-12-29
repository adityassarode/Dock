import * as vscode from "vscode";
import * as path from "path";
import { changesSince, revision } from "./core/git";
import { DockProject } from "./core/types";
import { handoff } from "./core/workflows";
import { AttentionService } from "./attention";
import { ProjectStore } from "./store";
import { isLocal, displayPath } from "./util";

export class WorkContext {
  private readonly reports = new Map<string, string>();
  private reportId = 0;

  constructor(
    private readonly store: ProjectStore,
    private readonly attention: AttentionService,
    ctx: vscode.ExtensionContext,
  ) {
    ctx.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider("dock-changes", {
        provideTextDocumentContent: (uri) => this.reports.get(uri.toString()),
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (doc.uri.scheme === "dock-changes") this.reports.delete(doc.uri.toString());
      }),
    );
  }

  private relative(p: DockProject, u: vscode.Uri): string | undefined {
    if (this.store.containing(u)?.id !== p.id) return;
    const rel = path.posix.relative(vscode.Uri.parse(p.uri).path, u.path);
    if (rel && !rel.startsWith("../")) return rel;
    return undefined;
  }

  private current(p: DockProject) {
    return this.store.pauseFor(p.id, this.attention.stateOf(p).branch);
  }

  async pause(p: DockProject): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const activeFile = editor && this.relative(p, editor.document.uri);
    const root = vscode.Uri.parse(p.uri);
    const branch = this.attention.stateOf(p).branch;
    const saved = this.current(p);
    const previous = saved?.branch === branch ? saved : undefined;
    const file = activeFile ?? previous?.file;
    const line = activeFile && editor ? editor.selection.active.line + 1 : previous?.line;
    const step = await vscode.window.showInputBox({
      title: "Pause " + p.name,
      prompt: file ? `Next step · ${file}:${line}` : "Next step · No file from this project is active",
      value: previous?.step ?? p.note ?? "",
      validateInput: (s) => (s.trim() ? undefined : "Enter your next step."),
    });
    if (!step?.trim()) return;
    const sha = vscode.workspace.isTrusted && isLocal(root) ? await revision(root.fsPath) : undefined;
    await this.store.savePause(p.id, { step: step.trim(), at: new Date().toISOString(), branch, file, line, revision: sha });
    vscode.window.setStatusBarMessage("Saved pause for " + p.name, 3000);
  }

  async resume(p: DockProject): Promise<void> {
    const pause = this.current(p);
    if (!pause) {
      void vscode.window.showInformationMessage("No saved pause for " + p.name);
      return;
    }
    if (pause.branch && pause.branch !== this.attention.stateOf(p).branch) {
      const pick = await vscode.window.showQuickPick(["Cancel", "Resume on current branch"], {
        title: "Paused on " + pause.branch,
        placeHolder: "Dock will leave the current checkout unchanged.",
      });
      if (pick !== "Resume on current branch") return;
    }
    if (pause.file) {
      const uri = vscode.Uri.joinPath(vscode.Uri.parse(p.uri), pause.file);
      if (this.relative(p, uri) !== pause.file) throw new Error("Saved file is outside the project.");
      try {
        const doc = await vscode.workspace.openTextDocument(uri);
        const pos = doc.validatePosition(new vscode.Position((pause.line ?? 1) - 1, 0));
        await vscode.window.showTextDocument(doc, { preview: false, selection: new vscode.Range(pos, pos) });
      } catch {
        void vscode.window.showWarningMessage("Could not reopen " + pause.file + ". Next step: " + pause.step);
        return;
      }
    } else if (!vscode.workspace.getWorkspaceFolder(vscode.Uri.parse(p.uri))) {
      const answer = await vscode.window.showInformationMessage(pause.step, "Open Project");
      if (answer === "Open Project")
        await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.parse(p.uri), { forceNewWindow: true });
      return;
    }
    await this.store.markOpened(p.id);
    void vscode.window.showInformationMessage("Next step: " + pause.step);
  }

  async clear(p: DockProject): Promise<void> {
    const saved = this.current(p);
    if (!saved) return;
    const answer = await vscode.window.showQuickPick(["Cancel", "Clear pause"], { title: p.name + " · " + saved.step });
    if (answer === "Clear pause") await this.store.clearPause(p.id, saved);
  }

  async changes(p: DockProject): Promise<void> {
    const pause = this.current(p);
    const root = vscode.Uri.parse(p.uri);
    if (!vscode.workspace.isTrusted || !isLocal(root) || !pause?.revision) {
      void vscode.window.showInformationMessage("Save a pause in a trusted local Git project with a commit first.");
      return;
    }
    const result = await changesSince(root.fsPath, pause.revision);
    const text = (s?: string) =>
      s === undefined
        ? "Unavailable. Check that Git and the saved commit are still available."
        : s.trimEnd() || "No changes";
    const content = [
      p.name,
      displayPath(root),
      "",
      "Committed since " + pause.revision,
      text(result.committed),
      "",
      "Current working tree (including staged files)",
      text(result.working),
    ].join("\n");
    const uri = vscode.Uri.from({
      scheme: "dock-changes",
      path: "/Changes since pause.txt",
      query: String(++this.reportId),
    });
    this.reports.set(uri.toString(), content);
    try {
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    } catch (error) {
      this.reports.delete(uri.toString());
      throw error;
    }
  }

  async handoff(p: DockProject): Promise<void> {
    const root = vscode.Uri.parse(p.uri);
    const branch = this.attention.stateOf(p).branch;
    const pause = this.current(p);
    const sha = vscode.workspace.isTrusted && isLocal(root) ? await revision(root.fsPath) : undefined;
    const refs = vscode.window.visibleTextEditors
      .map((e) => this.relative(p, e.document.uri))
      .filter((f): f is string => !!f);
    const content = handoff(p.name, pause ?? (p.note ? { step: p.note, at: "" } : undefined), branch, sha, refs);
    const doc = await vscode.workspace.openTextDocument({ content, language: "markdown" });
    await vscode.window.showTextDocument(doc, { preview: false });
  }
}
