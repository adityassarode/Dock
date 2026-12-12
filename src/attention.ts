import * as vscode from "vscode";
import { gitStatus, GitStatus, readBranch } from "./core/git";
import { inspectProject, RepoInspection } from "./core/gitintel";
import { DockProject } from "./core/types";
import { log } from "./log";
import { ProjectStore } from "./store";
import { cfg, isLocal } from "./util";

export interface ProjectState {
  branch?: string;
  status?: GitStatus;
  intel?: RepoInspection;
}

export interface RefreshSummary {
  checked: number;
  /** Projects that could not be checked, with the reason. */
  failed: Array<{ id: string; name: string; message: string }>;
}

interface CacheEntry {
  ts: number;
  status?: GitStatus;
  intel?: RepoInspection;
}

/**
 * Looks at your projects on your computer only: git changes, sensitive files and generated folders.
 * Everything is cached and runs a few projects at a time, so it stays light.
 */
export class AttentionService implements vscode.Disposable {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private readonly subs: vscode.Disposable[] = [];
  private inflight: Promise<RefreshSummary> | undefined;
  private lastFocusRun = 0;

  constructor(private readonly store: ProjectStore) {}

  start(): void {
    this.subs.push(
      vscode.window.onDidChangeWindowState((s) => {
        if (s.focused && Date.now() - this.lastFocusRun > 2 * 60_000) void this.refresh(false);
      }),
    );
    setTimeout(() => void this.refresh(false), 2500);
  }

  dispose(): void {
    this.subs.forEach((s) => s.dispose());
    this.emitter.dispose();
  }

  get enabled(): boolean {
    return cfg().get<boolean>("attention.enabled", true);
  }

  stateOf(p: DockProject): ProjectState {
    const uri = vscode.Uri.parse(p.uri);
    if (!isLocal(uri) || p.missing) return {};
    const hit = this.cache.get(p.id);
    return { branch: readBranch(uri.fsPath), status: hit?.status, intel: hit?.intel };
  }

  /** True when the project has unsaved git work, or a Git problem that needs a fix. */
  needsAttention(p: DockProject): boolean {
    if (!this.enabled) return false;
    const hit = this.cache.get(p.id);
    if (!hit) return false;
    const s = hit.status;
    return !!((s && (s.dirty || s.ahead > 0)) || hit.intel?.issues.some((i) => i.severity !== "info"));
  }

  /** A short sentence for the tooltip. */
  describe(p: DockProject): string {
    const hit = this.cache.get(p.id);
    if (!hit) return "";
    const parts: string[] = [];
    const worst = hit.intel?.issues.find((i) => i.severity !== "info");
    if (worst) parts.push(worst.title.toLowerCase());
    if (hit.status?.dirty) parts.push("changes not saved in git");
    if (hit.status?.ahead) parts.push(`${hit.status.ahead} commit${hit.status.ahead === 1 ? "" : "s"} not pushed`);
    return parts.join(", ");
  }

  /**
   * Checks the projects. Resolves when the work is finished.
   * If a check is already running, this joins it instead of starting a second scan; a forced refresh waits for it and then runs once more.
   * `always` runs even when the automatic checks are switched off (used by the Refresh button).
   */
  async refresh(force: boolean, always = false): Promise<RefreshSummary> {
    if (!always && !this.enabled) return { checked: 0, failed: [] };
    if (this.inflight) {
      const running = this.inflight;
      if (!force) return running;
      await running.catch(() => undefined);
      if (this.inflight) return this.inflight;
    }
    const job = this.run(force);
    this.inflight = job;
    try {
      return await job;
    } finally {
      if (this.inflight === job) this.inflight = undefined;
      this.emitter.fire();
    }
  }

  private async run(force: boolean): Promise<RefreshSummary> {
    this.lastFocusRun = Date.now();
    const summary: RefreshSummary = { checked: 0, failed: [] };
    const todo = this.store.projects.filter((p) => {
      const u = vscode.Uri.parse(p.uri);
      if (!isLocal(u) || p.missing) return false;
      return force || Date.now() - (this.cache.get(p.id)?.ts ?? 0) > 60_000;
    });
    const worker = async (): Promise<void> => {
      for (let p = todo.shift(); p; p = todo.shift()) {
        try {
          const entry = await this.inspect(vscode.Uri.parse(p.uri).fsPath);
          this.cache.set(p.id, entry);
          summary.checked++;
          if (entry.intel?.state === "error") summary.failed.push({ id: p.id, name: p.name, message: entry.intel.error ?? "Git did not answer." });
        } catch (e) {
          log.error(`check ${p.name}`, e);
          summary.failed.push({ id: p.id, name: p.name, message: e instanceof Error ? e.message : String(e) });
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return summary;
  }

  private async inspect(folder: string): Promise<CacheEntry> {
    const [status, intel] = await Promise.all([gitStatus(folder), inspectProject(folder)]);
    return { ts: Date.now(), status, intel };
  }

  async refreshOne(p: DockProject): Promise<void> {
    const u = vscode.Uri.parse(p.uri);
    if (!isLocal(u) || p.missing) return;
    try {
      this.cache.set(p.id, await this.inspect(u.fsPath));
    } catch (e) {
      log.error(`check ${p.name}`, e);
    }
    this.emitter.fire();
  }

  /** The cached Git inspection, or a fresh one when there is none. Used by the fix commands. */
  async intelFor(p: DockProject): Promise<RepoInspection | undefined> {
    const u = vscode.Uri.parse(p.uri);
    if (!isLocal(u) || p.missing) return undefined;
    await this.refreshOne(p);
    return this.cache.get(p.id)?.intel;
  }
}
