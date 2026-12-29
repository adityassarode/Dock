import * as vscode from "vscode";
import { activationCommand, shellKindFor } from "./core/detect";
import { DockProject } from "./core/types";
import { ProjectStore } from "./store";
import { baseName, cfg } from "./util";

export interface OpenTerminalOptions {
  cwd: vscode.Uri;
  name?: string;
  project?: DockProject;
  command?: string;
}

export class TerminalService implements vscode.Disposable {
  private readonly owners = new WeakMap<vscode.Terminal, string>();
  private readonly byProject = new Map<string, Set<vscode.Terminal>>();
  private readonly sub: vscode.Disposable;

  constructor(private readonly store: ProjectStore) {
    this.sub = vscode.window.onDidCloseTerminal((t) => {
      for (const set of this.byProject.values()) set.delete(t);
    });
  }

  dispose(): void {
    this.sub.dispose();
  }

  projectOf(terminal: vscode.Terminal): DockProject | undefined {
    const cwd = terminal.shellIntegration?.cwd;
    return cwd ? this.store.containing(cwd) : this.store.byId(this.owners.get(terminal) ?? "");
  }

  hasTerminal(id: string): boolean {
    return vscode.window.terminals.some(t => this.projectOf(t)?.id === id);
  }

  /** How many terminals Dock started for this project are still open. */
  runningCount(projectId: string): number {
    return this.byProject.get(projectId)?.size ?? 0;
  }

  /** Closes the terminals Dock started for a project (this stops dev servers). */
  stop(projectId: string): number {
    const set = this.byProject.get(projectId);
    if (!set) return 0;
    const n = set.size;
    for (const t of [...set]) t.dispose();
    set.clear();
    return n;
  }

  canRun(): boolean {
    if (vscode.workspace.isTrusted) return true;
    void vscode.window.showWarningMessage("Trust this workspace before opening a Dock terminal or running commands.");
    return false;
  }

  /** Opens a terminal in a folder. A Python environment is activated first when the project has one. */
  async open(opts: OpenTerminalOptions): Promise<vscode.Terminal | undefined> {
    if (!this.canRun()) return;
    const project = opts.project ?? this.store.containing(opts.cwd);
    const name = opts.name ?? project?.name ?? baseName(opts.cwd);
    const terminal = vscode.window.createTerminal({ name, cwd: opts.cwd });
    if (project) this.owners.set(terminal, project.id);
    terminal.show();

    if (project && cfg().get<boolean>("terminal.activateEnvironment", true)) {
      const act = activationCommand(this.store.effectiveEnv(project), shellKindFor(vscode.env.shell));
      if (act) terminal.sendText(act, true);
    }
    if (opts.command) terminal.sendText(opts.command, true);
    return terminal;
  }

  async runInProject(project: DockProject, command: string, label: string, subdir?: string): Promise<void> {
    const root = vscode.Uri.parse(project.uri);
    const cwd = subdir ? vscode.Uri.joinPath(root, subdir) : root;
    const terminal = await this.open({ cwd, project, name: `${project.name} · ${label}`, command });
    if (!terminal) return;
    const set = this.byProject.get(project.id) ?? new Set<vscode.Terminal>();
    set.add(terminal);
    this.byProject.set(project.id, set);
  }
}
