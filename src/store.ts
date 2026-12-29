import { Pause, pauseFor } from "./core/workflows";
import { randomUUID } from "crypto";
import * as fs from "fs";
import * as vscode from "vscode";
import { detectEnv, detectKind } from "./core/detect";
import { DockFile, DockProject, DockSet, DockState, EnvInfo } from "./core/types";
import { baseName, isInside, isLocal } from "./util";

const KEY = "dock.v2";
const LEGACY_KEY = "dockProjects";

export class ProjectStore {
  private state: DockState = { version: 2, projects: [], files: [], sets: [], dismissed: [], ignored: [] };
  private readonly emitter = new vscode.EventEmitter<void>();
  public readonly onDidChange = this.emitter.event;

  constructor(private readonly ctx: vscode.ExtensionContext) {
    this.load();
  }

  // ---------- load / save ----------

  private load(): void {
    const stored = this.ctx.globalState.get<DockState>(KEY);
    if (stored?.version === 2) {
      this.state = { version: 2, projects: stored.projects ?? [], files: stored.files ?? [], sets: stored.sets ?? [], dismissed: stored.dismissed ?? [], ignored: stored.ignored ?? [] };
      // Clean up fields that older versions saved.
      for (const p of this.state.projects as Array<DockProject & Record<string, unknown>>) {
        delete p.stack;
        delete p.languages;
        delete p.layout;
        p.runCommands = p.runCommands ?? [];
        p.env = p.env ?? { kind: "none" };
      }
      return;
    }
    // Migrate from Dock 0.1.x (it stored plain paths only).
    const legacy = this.ctx.globalState.get<{ projects: Array<{ name: string; path: string; createdAt?: string }> }>(LEGACY_KEY);
    if (legacy?.projects?.length) {
      this.state.projects = legacy.projects.map((p) => this.blank(vscode.Uri.file(p.path), p.name, p.createdAt));
      void this.save();
    }
  }

  private pauses(id: string): Pause[] {
    return this.ctx.globalState.get<Pause[]>("dock.pauses." + id) ?? [];
  }

  pauseFor(id: string, branch?: string): Pause | undefined {
    return pauseFor(this.pauses(id), branch);
  }

  async savePause(id: string, entry: Pause): Promise<void> {
    const others = this.pauses(id).filter(p => p.branch !== entry.branch);
    await this.ctx.globalState.update("dock.pauses." + id, [entry, ...others]);
    this.emitter.fire();
  }

  async clearPause(id: string, entry: Pause): Promise<void> {
    const others = this.pauses(id).filter(p => p.at !== entry.at || p.branch !== entry.branch);
    await this.ctx.globalState.update("dock.pauses." + id, others.length ? others : undefined);
    this.emitter.fire();
  }

  private async save(): Promise<void> {
    await this.ctx.globalState.update(KEY, this.state);
    this.emitter.fire();
  }

  private blank(uri: vscode.Uri, name?: string, addedAt?: string): DockProject {
    return {
      id: randomUUID(),
      name: name?.trim() || baseName(uri),
      uri: uri.toString(),
      pinned: false,
      env: { kind: "none" },
      runCommands: [],
      addedAt: addedAt ?? new Date().toISOString(),
    };
  }

  // ---------- reads ----------

  get projects(): readonly DockProject[] {
    return this.state.projects;
  }

  get sets(): readonly DockSet[] {
    return this.state.sets;
  }

  get files(): readonly DockFile[] {
    return this.state.files;
  }

  get ignored(): readonly string[] {
    return this.state.ignored;
  }

  byId(id: string): DockProject | undefined {
    return this.state.projects.find((p) => p.id === id);
  }

  byUri(uri: vscode.Uri): DockProject | undefined {
    const s = uri.toString();
    return this.state.projects.find((p) => p.uri === s);
  }

  /** The project that contains this path (the deepest match wins). */
  containing(uri: vscode.Uri): DockProject | undefined {
    let best: DockProject | undefined;
    let bestLen = -1;
    for (const p of this.state.projects) {
      const pu = vscode.Uri.parse(p.uri);
      if (pu.scheme !== uri.scheme || pu.authority !== uri.authority) continue;
      if (isInside(uri.path, pu.path) && pu.path.length > bestLen) {
        best = p;
        bestLen = pu.path.length;
      }
    }
    return best;
  }

  /** The project for the first folder of the current window. */
  current(): DockProject | undefined {
    const first = vscode.workspace.workspaceFolders?.[0]?.uri;
    return first ? this.byUri(first) : undefined;
  }

  effectiveEnv(p: DockProject): EnvInfo {
    return p.envOverride ?? p.env;
  }

  groups(): string[] {
    return Array.from(new Set(this.state.projects.map((p) => p.group).filter((g): g is string => !!g))).sort((a, b) => a.localeCompare(b));
  }

  // ---------- writes: projects ----------

  async add(uri: vscode.Uri, opts: { name?: string; auto?: boolean } = {}): Promise<{ project: DockProject; created: boolean }> {
    const existing = this.byUri(uri);
    if (existing) return { project: existing, created: false };
    const [project] = await this.addMany([uri], opts);
    return { project, created: true };
  }

  /** Adds several folders with a single save. Existing ones are skipped. */
  async addMany(uris: vscode.Uri[], opts: { name?: string; auto?: boolean; names?: Map<string, string> } = {}): Promise<DockProject[]> {
    const added: DockProject[] = [];
    for (const uri of uris) {
      if (this.byUri(uri) || added.some((a) => a.uri === uri.toString())) continue;
      const project = this.blank(uri, opts.names?.get(uri.toString()) ?? opts.name);
      project.auto = opts.auto;
      await this.refreshMeta(project, false);
      added.push(project);
      this.state.ignored = this.state.ignored.filter((i) => i !== uri.toString());
    }
    if (added.length) {
      this.state.projects.unshift(...added);
      await this.save();
    }
    return added;
  }

  async refreshMeta(p: DockProject, persist = true): Promise<void> {
    const uri = vscode.Uri.parse(p.uri);
    if (isLocal(uri)) {
      if (!fs.existsSync(uri.fsPath)) {
        p.missing = true;
      } else {
        p.missing = false;
        const kind = detectKind(uri.fsPath);
        p.kind = kind?.label;
        p.kindSource = kind?.source;
        p.env = detectEnv(uri.fsPath);
      }
    }
    if (persist) await this.save();
  }

  async refreshAll(): Promise<void> {
    for (const p of this.state.projects) await this.refreshMeta(p, false);
    await this.save();
  }

  async update(id: string, patch: Partial<DockProject>): Promise<void> {
    const p = this.byId(id);
    if (!p) return;
    Object.assign(p, patch);
    await this.save();
  }

  async remove(id: string, remember = false): Promise<void> {
    const p = this.byId(id);
    if (!p) return;
    this.state.projects = this.state.projects.filter((x) => x.id !== id);
    this.state.sets.forEach((s) => (s.projectIds = s.projectIds.filter((i) => i !== id)));
    if (remember && !this.state.ignored.includes(p.uri)) this.state.ignored.push(p.uri);
    await this.save();
  }

  /** Puts a removed project back where it was (used by Undo). */
  async insert(project: DockProject, index: number): Promise<void> {
    if (this.byId(project.id) || this.byUri(vscode.Uri.parse(project.uri))) return;
    this.state.projects.splice(Math.min(index, this.state.projects.length), 0, project);
    this.state.ignored = this.state.ignored.filter((i) => i !== project.uri);
    await this.save();
  }

  indexOf(id: string): number {
    return this.state.projects.findIndex((p) => p.id === id);
  }

  async markOpened(id: string): Promise<void> {
    const p = this.byId(id);
    if (!p) return;
    p.lastOpened = new Date().toISOString();
    await this.save();
  }

  /** Pin or unpin several projects. */
  async pin(ids: string[], pinned: boolean): Promise<void> {
    for (const id of ids) {
      const p = this.byId(id);
      if (p) {
        p.pinned = pinned;
        if (pinned) p.group = undefined;
      }
    }
    await this.save();
  }

  /** Put projects in a group (or no group). Grouped projects are not pinned. */
  async setGroup(ids: string[], group: string | undefined): Promise<void> {
    for (const id of ids) {
      const p = this.byId(id);
      if (p) {
        p.group = group;
        p.pinned = false;
      }
    }
    await this.save();
  }

  /** Moves projects so they sit just before the target. No target means the end. */
  async moveBefore(ids: string[], targetId: string | undefined): Promise<void> {
    const moving = this.state.projects.filter((p) => ids.includes(p.id));
    if (!moving.length) return;
    const rest = this.state.projects.filter((p) => !ids.includes(p.id));
    let at = targetId ? rest.findIndex((p) => p.id === targetId) : rest.length;
    if (at < 0) at = rest.length;
    this.state.projects = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    await this.save();
  }

  async relink(id: string, uri: vscode.Uri): Promise<void> {
    const p = this.byId(id);
    if (!p) return;
    p.uri = uri.toString();
    p.missing = false;
    await this.refreshMeta(p, false);
    await this.save();
  }

  async checkMissing(): Promise<void> {
    let changed = false;
    for (const p of this.state.projects) {
      const u = vscode.Uri.parse(p.uri);
      if (!isLocal(u)) continue;
      const missing = !fs.existsSync(u.fsPath);
      if (!!p.missing !== missing) {
        p.missing = missing;
        changed = true;
      }
    }
    if (changed) await this.save();
  }

  // ---------- single files ----------

  /** Pins or unpins single files. Pinned files stay at the top of the list. */
  async pinFiles(ids: string[], pinned: boolean): Promise<void> {
    for (const id of ids) {
      const f = this.fileById(id);
      if (f) f.pinned = pinned ? true : undefined;
    }
    await this.save();
  }


  fileById(id: string): DockFile | undefined {
    return this.state.files.find((f) => f.id === id);
  }

  async addFiles(uris: vscode.Uri[]): Promise<DockFile[]> {
    const added: DockFile[] = [];
    for (const uri of uris) {
      const key = uri.toString();
      if (this.state.files.some((f) => f.uri === key) || added.some((f) => f.uri === key)) continue;
      added.push({ id: randomUUID(), name: baseName(uri), uri: key, addedAt: new Date().toISOString() });
    }
    if (added.length) {
      this.state.files.unshift(...added);
      await this.save();
    }
    return added;
  }

  async removeFile(id: string): Promise<DockFile | undefined> {
    const f = this.fileById(id);
    if (!f) return undefined;
    this.state.files = this.state.files.filter((x) => x.id !== id);
    await this.save();
    return f;
  }

  async markFileOpened(id: string): Promise<void> {
    const f = this.fileById(id);
    if (!f) return;
    f.lastOpened = new Date().toISOString();
    await this.ctx.globalState.update(KEY, this.state); // quiet save: no refresh needed
  }

  // ---------- notifications the user hid ----------

  isDismissed(id: string): boolean {
    return this.state.dismissed.includes(id);
  }

  async dismiss(id: string): Promise<void> {
    if (!this.state.dismissed.includes(id)) this.state.dismissed.push(id);
    await this.save();
  }

  async restoreDismissed(id: string): Promise<void> {
    this.state.dismissed = this.state.dismissed.filter(key => key !== id);
    await this.save();
  }

  async resetDismissed(): Promise<void> {
    this.state.dismissed = [];
    await this.save();
  }

  // ---------- sets ----------

  setById(id: string): DockSet | undefined {
    return this.state.sets.find((s) => s.id === id);
  }

  async createSet(name: string, projectIds: string[]): Promise<DockSet> {
    const set: DockSet = { id: randomUUID(), name: name.trim(), projectIds: [...projectIds] };
    this.state.sets.push(set);
    await this.save();
    return set;
  }

  async updateSet(id: string, patch: Partial<DockSet>): Promise<void> {
    const s = this.setById(id);
    if (!s) return;
    Object.assign(s, patch);
    await this.save();
  }

  async deleteSet(id: string): Promise<void> {
    this.state.sets = this.state.sets.filter((s) => s.id !== id);
    await this.save();
  }

  // ---------- export / import ----------

  exportJson(): string {
    const clean = this.state.projects.map(({ missing: _m, ...rest }) => rest);
    return JSON.stringify({ dock: 2, projects: clean, files: this.state.files.map(({ id: _i, ...rest }) => rest) }, null, 2);
  }

  async importJson(text: string): Promise<number> {
    const data = JSON.parse(text) as { projects?: DockProject[]; files?: Array<{ uri: string; name?: string }> };
    let n = 0;
    for (const f of data.files ?? []) {
      if (f?.uri && !this.state.files.some((x) => x.uri === f.uri)) {
        this.state.files.push({ id: randomUUID(), name: f.name ?? baseName(vscode.Uri.parse(f.uri)), uri: f.uri, addedAt: new Date().toISOString() });
        n++;
      }
    }
    for (const raw of data.projects ?? []) {
      if (!raw?.uri || this.state.projects.some((p) => p.uri === raw.uri)) continue;
      this.state.projects.push({
        ...this.blank(vscode.Uri.parse(raw.uri), raw.name, raw.addedAt),
        pinned: !!raw.pinned,
        group: raw.group,
        note: raw.note,
        env: raw.env ?? { kind: "none" },
        envOverride: raw.envOverride,
        runCommands: raw.runCommands ?? [],
      });
      n++;
    }
    await this.save();
    return n;
  }
}
