import * as vscode from "vscode";
import { Finding } from "./core/types";
import { DockProject } from "./core/types";

export interface IssueInfo {
  key: string;
  projectId: string;
  projectName: string;
  root: vscode.Uri;
  finding: Finding;
}

interface Result {
  name: string;
  root: vscode.Uri;
  findings: Finding[];
}

/**
 * Keeps the results of "Check for Secrets".
 * They are shown at the top of the Dock list, and also in the Problems panel.
 */
export class SafetyDiagnostics implements vscode.CodeActionProvider, vscode.Disposable {
  private readonly collection = vscode.languages.createDiagnosticCollection("Dock");
  private readonly results = new Map<string, Result>();
  private readonly ran = new Set<string>();
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  static readonly kinds = [vscode.CodeActionKind.QuickFix];

  /** Saves the results for one project. Returns how many problems are in files. */
  set(project: DockProject, root: vscode.Uri, findings: Finding[]): number {
    this.ran.add(project.id);
    const real = findings.filter((f) => f.file);
    if (real.length) this.results.set(project.id, { name: project.name, root, findings: real });
    else this.results.delete(project.id);
    this.rebuild();
    return real.length;
  }

  issues(): IssueInfo[] {
    const out: IssueInfo[] = [];
    for (const [projectId, r] of this.results) {
      for (const f of r.findings) {
        out.push({ key: `${projectId}|${f.file}|${f.line ?? 0}|${f.title}`, projectId, projectName: r.name, root: r.root, finding: f });
      }
    }
    return out;
  }

  projectIds(): string[] {
    return [...this.results.keys()];
  }

  /** What the deep check found in a project. Undefined when it has not been run yet. */
  deepFor(projectId: string): Finding[] | undefined {
    if (!this.ran.has(projectId)) return undefined;
    return this.results.get(projectId)?.findings ?? [];
  }

  /** Forgets one project's results (after a fix, so the next check is fresh). */
  forget(projectId: string): void {
    this.ran.delete(projectId);
    this.results.delete(projectId);
    this.rebuild();
  }

  dismiss(key: string): void {
    for (const [id, r] of this.results) {
      const left = r.findings.filter((f) => `${id}|${f.file}|${f.line ?? 0}|${f.title}` !== key);
      if (left.length === r.findings.length) continue;
      if (left.length) this.results.set(id, { ...r, findings: left });
      else this.results.delete(id);
    }
    this.rebuild();
  }

  clear(): void {
    this.results.clear();
    this.ran.clear();
    this.rebuild();
  }

  private rebuild(): void {
    this.collection.clear();
    if (!vscode.workspace.getConfiguration("dock").get<boolean>("safety.showInProblemsPanel", true)) {
      this.emitter.fire();
      return;
    }
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const i of this.issues()) {
      const f = i.finding;
      const uri = vscode.Uri.joinPath(i.root, f.file as string);
      const line = Math.max(0, (f.line ?? 1) - 1);
      const d = new vscode.Diagnostic(
        new vscode.Range(line, 0, line, 200),
        `${f.title}. ${f.detail}`,
        f.severity === "high" ? vscode.DiagnosticSeverity.Error : f.severity === "info" ? vscode.DiagnosticSeverity.Information : vscode.DiagnosticSeverity.Warning,
      );
      d.source = "Dock";
      if (f.fix) d.code = f.fix;
      const key = uri.toString();
      byFile.set(key, [...(byFile.get(key) ?? []), d]);
    }
    for (const [key, diags] of byFile) this.collection.set(vscode.Uri.parse(key), diags);
    this.emitter.fire();
  }

  provideCodeActions(doc: vscode.TextDocument, _range: vscode.Range, ctx: vscode.CodeActionContext): vscode.CodeAction[] {
    const out: vscode.CodeAction[] = [];
    for (const d of ctx.diagnostics) {
      if (d.source === "Dock" && d.code === "gitignore-fix") {
        const a = new vscode.CodeAction("Add to .gitignore", vscode.CodeActionKind.QuickFix);
        a.diagnostics = [d];
        a.isPreferred = true;
        a.command = { command: "dock.fixGitignore", title: "Add to .gitignore", arguments: [doc.uri] };
        out.push(a);
      }
    }
    return out;
  }

  dispose(): void {
    this.collection.dispose();
    this.emitter.dispose();
  }
}
