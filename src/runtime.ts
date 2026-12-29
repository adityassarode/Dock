import * as vscode from "vscode";
import * as path from "path";
import { promises as fs } from "fs";
import { agentName } from "./core/workflows";
import { DockProject, DockSet, RunCommand } from "./core/types";
import { checkHealth, Check, commandPorts, endpoints, listeningPorts } from "./core/services";
import { TerminalService } from "./terminals";
import { ProjectStore } from "./store";
import { isInside, isLocal } from "./util";

type Session = {
  name: string;
  project?: string;
  terminal?: vscode.Terminal;
  started: number;
  ended?: number;
  status: string;
};
type Launch = vscode.QuickPickItem & { project?: DockProject; task?: RunCommand };
export class Runtime {
  private readonly event = new vscode.EventEmitter<void>();
  readonly onChange = this.event.event;
  private sessions: Session[] = [];
  private readonly running = new Map<vscode.TerminalShellExecution, Session>();
  private readonly ids = new WeakMap<vscode.Terminal, string>();
  private serial = 0;
  ports?: number[];
  portError = "";
  checks: Check[] = [];
  checking = false;

  constructor(
    private ctx: vscode.ExtensionContext,
    private store: ProjectStore,
    private terminals: TerminalService,
  ) {
    ctx.subscriptions.push(
      this.event,
      vscode.window.onDidOpenTerminal(() => this.event.fire()),
      vscode.window.onDidCloseTerminal((t) => {
        for (const [exec, session] of this.running) if (session.terminal === t) this.finish(exec, "Closed");
        for (const s of this.sessions) if (s.terminal === t) s.terminal = undefined;
        this.event.fire();
      }),
    );
    if (typeof vscode.window.onDidChangeTerminalShellIntegration === "function") {
      ctx.subscriptions.push(vscode.window.onDidChangeTerminalShellIntegration(() => this.event.fire()));
    }
    // Shell execution events were added after Dock's minimum VS Code version.
    if (typeof vscode.window.onDidStartTerminalShellExecution === "function") {
      ctx.subscriptions.push(
        vscode.window.onDidStartTerminalShellExecution((e) => {
          if (!vscode.workspace.isTrusted) return;
          const name = agentName(e.execution.commandLine.value);
          if (!name) return;
          const cwd = e.execution.cwd ?? e.shellIntegration.cwd;
          const project = cwd ? store.containing(cwd) : terminals.projectOf(e.terminal);
          const session = { name, project: project?.name, terminal: e.terminal, started: Date.now(), status: "Running" };
          this.sessions.unshift(session);
          this.running.set(e.execution, session);
          this.event.fire();
        }),
        vscode.window.onDidEndTerminalShellExecution((e) => {
          this.finish(e.execution, e.exitCode === undefined ? "Ended" : e.exitCode ? "Exit " + e.exitCode : "Completed");
        }),
      );
    }
  }

  private finish(exec: vscode.TerminalShellExecution, status: string) {
    const s = this.running.get(exec);
    if (!s) return;
    s.ended = Date.now();
    s.status = status;
    this.running.delete(exec);
    this.sessions = this.sessions.filter((row, i) => !row.ended || i < 50);
    this.event.fire();
  }

  private id(t: vscode.Terminal) {
    if (!this.ids.has(t)) this.ids.set(t, String(++this.serial));
    return this.ids.get(t);
  }

  reveal(id: string) {
    vscode.window.terminals.find((t) => this.id(t) === id)?.show();
  }

  get configured() {
    return this.ctx.workspaceState.get<string>("dock.health", "");
  }

  snapshot() {
    return {
      supported: typeof vscode.window.onDidStartTerminalShellExecution === "function",
      sessions: this.sessions.map(({ terminal, ...s }) => ({ ...s, terminal: terminal && this.id(terminal) })),
      terminals: vscode.window.terminals.map((t) => ({
        id: this.id(t),
        name: t.name,
        project: this.terminals.projectOf(t)?.name,
        integrated: !!t.shellIntegration,
      })),
      ports: this.ports,
      portError: this.portError,
      checks: this.checks,
      checking: this.checking,
      configured: this.configured,
    };
  }

  private trusted() {
    if (vscode.workspace.isTrusted) return true;
    void vscode.window.showWarningMessage("This action requires a trusted workspace.");
    return false;
  }

  async configure() {
    if (!this.trusted() || this.checking) return;
    const text = await vscode.window.showInputBox({
      title: "Service health · HTTP on 127.0.0.1",
      prompt: "Read-only GET endpoints on the extension host. Separate with commas, or clear to remove.",
      value: this.configured,
      placeHolder: "3000/health, 8000/ready",
      validateInput: (text) => {
        try {
          endpoints(text);
        } catch (e) {
          return (e as Error).message;
        }
        return undefined;
      },
    });
    if (text === undefined) return;
    await this.ctx.workspaceState.update("dock.health", text.trim());
    this.checks = [];
    this.event.fire();
  }

  async inspect(health: boolean) {
    if (!this.trusted() || this.checking) return;
    this.checking = true;
    this.event.fire();
    try {
      this.portError = "";
      this.ports = await listeningPorts().catch(() => {
        this.portError = "The system listener table is unavailable.";
        return undefined;
      });
      if (health) this.checks = await Promise.all(endpoints(this.configured).map((e) => checkHealth(e)));
    } finally {
      this.checking = false;
      this.event.fire();
    }
  }

  async startSet(set: DockSet) {
    if (!this.trusted()) return;
    const ports = await listeningPorts().catch(() => undefined);
    const seen = new Set<number>();
    const rows: Launch[] = [];
    const skipped: string[] = [];
    for (const id of set.projectIds) {
      const p = this.store.byId(id);
      if (!p) {
        skipped.push("Removed project");
        continue;
      }
      const root = vscode.Uri.parse(p.uri);
      if (!isLocal(root) || p.missing) {
        skipped.push(p.name + " · Folder unavailable");
        continue;
      }
      if (this.terminals.runningCount(p.id)) {
        skipped.push(p.name + " · Dock terminal already open");
        continue;
      }
      const tasks = p.runCommands.filter((c) => c.start);
      if (!tasks.length) skipped.push(p.name + " · No startup commands");
      const rootPath = await fs.realpath(root.fsPath).catch(() => undefined);
      for (const task of tasks) {
        const cwd = path.resolve(root.fsPath, task.cwd || ".");
        const real =
          !path.isAbsolute(task.cwd || "") && isInside(cwd, root.fsPath) && (await fs.realpath(cwd).catch(() => undefined));
        if (
          !rootPath ||
          !real ||
          !isInside(real, rootPath) ||
          !(await fs.stat(real).then(
            (stat) => stat.isDirectory(),
            () => false,
          )) ||
          !task.command?.trim() ||
          /[\r\n\0]/.test(task.command)
        ) {
          skipped.push(p.name + " · Check command or working directory");
          continue;
        }
        const warnings: string[] = [];
        for (const n of commandPorts(task.command)) {
          if (ports?.includes(n)) warnings.push("Port " + n + " in use");
          else if (seen.has(n)) warnings.push("Port " + n + " requested twice");
          seen.add(n);
        }
        rows.push({
          label: p.name + " · " + task.label,
          description: warnings.join(" · "),
          detail: cwd + "  →  " + task.command,
          project: p,
          task: { ...task },
          picked: !warnings.length,
        });
      }
    }
    if (!rows.length) {
      void vscode.window.showInformationMessage("No commands to start. " + skipped.join(". "));
      return;
    }
    const picks = await vscode.window.showQuickPick(rows, {
      title: "Start " + set.name + " · Review commands" + (ports ? "" : " · Ports unavailable"),
      placeHolder: skipped.length
        ? "Skipped: " + skipped.join(" • ")
        : "Choose commands. Entries with port warnings start unchecked.",
      canPickMany: true,
    });
    if (!picks?.length) return;
    const confirm = await vscode.window.showQuickPick(
      [
        { label: "Cancel", detail: skipped.length ? "Skipped: " + skipped.join(" • ") : undefined },
        { label: "Start selected commands", detail: picks.map((p) => p.label).join(" • ") },
      ],
      {
        title:
          picks.length === 1 ? "Run this command in a terminal?" : `Run ${picks.length} commands in separate terminals?`,
        placeHolder: "Only start commands in folders you trust. Project environment settings apply.",
      },
    );
    if (confirm?.label !== "Start selected commands" || !this.trusted()) return;
    for (const { project, task } of picks)
      if (project && task) {
        await this.terminals.runInProject(project, task.command, task.label, task.cwd);
      }
  }
}
