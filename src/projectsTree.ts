import * as fs from "fs";
import * as vscode from "vscode";
import { confirmAction } from "./prompts";
import { AttentionService } from "./attention";
import { DockFile, DockProject, DockSet } from "./core/types";
import { FolderState, IconProvider } from "./icons";
import { FILES_MIME, PROJECTS_MIME, URI_LIST } from "./mimes";
import { ProjectStore } from "./store";
import { baseName, cfg, displayPath, isInside, isLocal, parentOf, relativeTime } from "./util";

export type Node = GroupNode | ProjectNode | SetNode | FileNode | DockFileNode;

/** A group the user made, or the "Sets" heading. */
export class GroupNode extends vscode.TreeItem {
  readonly kind = "group" as const;
  parent: Node | undefined = undefined;
  constructor(public readonly key: string, label: string, public readonly projects: DockProject[]) {
    super(label, vscode.TreeItemCollapsibleState.Expanded);
    this.id = `g:${key}`;
    this.contextValue = "dockGroup";
    this.iconPath = key === "sets"
      ? new vscode.ThemeIcon("layers", new vscode.ThemeColor("charts.purple"))
      : new vscode.ThemeIcon("library", new vscode.ThemeColor("charts.yellow"));
    this.description = key === "sets" ? "" : String(projects.length);
  }
}

export class SetNode extends vscode.TreeItem {
  readonly kind = "set" as const;
  constructor(public readonly set: DockSet, public parent: Node | undefined, count: number) {
    super(set.name, vscode.TreeItemCollapsibleState.Collapsed);
    this.id = `set:${set.id}`;
    this.contextValue = "dockSet";
    this.iconPath = new vscode.ThemeIcon("package", new vscode.ThemeColor("charts.purple"));
    this.description = `${count} project${count === 1 ? "" : "s"}`;
    this.tooltip = "A set opens its projects together in one window.";
  }
}

export interface ProjectInfo {
  branch?: string;
  status?: { dirty: boolean; ahead: number; behind: number };
  pending: string;
  step?: string;
  hasRevision?: boolean;
  current: boolean;
  click: string;
  state: FolderState;
}

export class ProjectNode extends vscode.TreeItem {
  readonly kind = "project" as const;
  /** The folder of the project. Commands read this. */
  readonly uri: vscode.Uri;
  readonly state: FolderState;
  constructor(public readonly project: DockProject, public parent: Node | undefined, info: ProjectInfo) {
    super(project.name, project.missing ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Collapsed);
    this.uri = vscode.Uri.parse(project.uri);
    this.state = info.state;
    this.id = `${parent?.id ?? "root"}/${project.id}`;
    this.resourceUri = vscode.Uri.parse(`dock-project:/${project.id}`);
    this.contextValue = "dockProject" + (project.pinned ? ".pinned" : "") + (project.missing ? ".missing" : "");

    if (info.step && !project.missing) this.contextValue += info.hasRevision ? ".paused.git" : ".paused";

    const bits: string[] = [];
    if (info.current) bits.push("Active");
    if (info.step) bits.push("Paused");
    if (info.branch) bits.push(info.branch);
    else if (project.kind && !info.current) bits.push(project.kind);
    if (info.status?.ahead) bits.push(`↑${info.status.ahead}`);
    if (info.status?.behind) bits.push(`↓${info.status.behind}`);
    this.description = project.missing ? "folder not found" : bits.join(" · ");

    if (project.missing) this.iconPath = new vscode.ThemeIcon("warning", new vscode.ThemeColor("list.warningForeground"));

    const md = new vscode.MarkdownString(undefined, true);
    md.appendMarkdown(`**${project.name}**${info.current ? "  ·  open in this window" : ""}\n\n`);
    md.appendText(`${displayPath(this.uri)}\n`);
    if (info.step) md.appendText("Next step: " + info.step + "\n");
    if (project.note) md.appendMarkdown(`\n📝 ${project.note.replace(/[<>]/g, "")}\n`);
    if (project.kind) md.appendMarkdown(`\n${project.kind}  \n_from ${project.kindSource}_\n`);
    if (info.pending) md.appendMarkdown(`\n**Needs a look:** ${info.pending}. Click the bell for details.\n`);
    if (project.lastOpened) md.appendMarkdown(`\nLast opened ${relativeTime(project.lastOpened)}\n`);
    if (project.missing) md.appendMarkdown(`\nThis folder was moved or deleted. Right-click to find it again.\n`);
    this.tooltip = md;

    if (!project.missing && info.click !== "expand") {
      this.command = { command: info.click === "openNewWindow" ? "dock.openNewWindow" : "dock.open", title: "Open", arguments: [this] };
    }
  }
}

/** A single file added to Dock without its folder. */
export class DockFileNode extends vscode.TreeItem {
  readonly kind = "dockfile" as const;
  parent: Node | undefined = undefined;
  readonly uri: vscode.Uri;
  constructor(public readonly file: DockFile) {
    super(vscode.Uri.parse(file.uri), vscode.TreeItemCollapsibleState.None);
    this.uri = vscode.Uri.parse(file.uri);
    this.id = `dockfile:${file.id}`;
    const gone = isLocal(this.uri) && !fs.existsSync(this.uri.fsPath);
    this.contextValue = "dockFileItem" + (file.pinned ? ".pinned" : "") + (gone ? ".missing" : "");
    this.description = gone ? "file not found" : baseName(parentOf(this.uri));
    this.tooltip = (file.pinned ? "Pinned. " : "") + displayPath(this.uri);
    if (gone) this.iconPath = new vscode.ThemeIcon("warning", new vscode.ThemeColor("list.warningForeground"));
    else {
      this.iconPath = vscode.ThemeIcon.File;
      this.command = { command: "dock.file.open", title: "Open", arguments: [this] };
    }
  }
}

export class FileNode extends vscode.TreeItem {
  readonly kind = "file" as const;
  constructor(public readonly uri: vscode.Uri, public readonly isDir: boolean, public parent: Node) {
    super(uri, isDir ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    this.id = `${parent.id}|${uri.toString()}`;
    this.contextValue = isDir ? "dockFolder" : "dockFile";
    this.iconPath = isDir ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
    if (!isDir) this.command = { command: "dock.files.open", title: "Open", arguments: [uri] };
  }
}

export class ProjectsTree implements vscode.TreeDataProvider<Node>, vscode.TreeDragAndDropController<Node> {
  readonly dragMimeTypes = [PROJECTS_MIME, FILES_MIME, URI_LIST];
  readonly dropMimeTypes = [PROJECTS_MIME, FILES_MIME];
  private readonly emitter = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  view?: vscode.TreeView<Node>;
  // A project can be expanded in the library and collapsed inside a set.
  private readonly expanded = new Set<string>();

  setExpanded(node: Node, expanded: boolean): void {
    if (node.kind !== "project" || !node.id || this.expanded.has(node.id) === expanded) return;
    if (expanded) this.expanded.add(node.id);
    else this.expanded.delete(node.id);
    this.refresh(node);
  }

  constructor(private readonly store: ProjectStore, private readonly attention: AttentionService, private readonly icons: IconProvider) {}

  refresh(node?: Node): void {
    this.emitter.fire(node);
  }

  getTreeItem(el: Node): vscode.TreeItem {
    if (el.kind === "project" && el.id && !el.project.missing) {
      el.iconPath = this.icons.folder(el.state, this.expanded.has(el.id));
    }
    return el;
  }

  getParent(el: Node): Node | undefined {
    return el.parent;
  }

  // ---------- building nodes ----------

  private sorted(): DockProject[] {
    const sort = cfg().get<string>("sortBy", "manual");
    const list = [...this.store.projects];
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "recent") list.sort((a, b) => (b.lastOpened ?? "").localeCompare(a.lastOpened ?? ""));
    return list;
  }

  private projectNode(p: DockProject, parent: Node | undefined): ProjectNode {
    const st = this.attention.stateOf(p);
    const current = this.store.current()?.id === p.id;
    const state: FolderState = this.attention.needsAttention(p) ? "work" : current ? "open" : "base";
    const pause = this.store.pauseFor(p.id, st.branch);
    return new ProjectNode(p, parent, {
      branch: st.branch, step: pause?.step, hasRevision: !!pause?.revision, status: st.status,
      pending: this.attention.describe(p), current, click: cfg().get<string>("clickBehavior", "expand"), state,
    });
  }

  async getChildren(el?: Node): Promise<Node[]> {
    if (!el) return this.roots();
    if (el.kind === "group") {
      if (el.key === "sets") return this.store.sets.map((s) => new SetNode(s, el, s.projectIds.filter((id) => this.store.byId(id)).length));
      return el.projects.map((p) => this.projectNode(p, el));
    }
    if (el.kind === "set") {
      return el.set.projectIds.map((id) => this.store.byId(id)).filter((p): p is DockProject => !!p).map((p) => this.projectNode(p, el));
    }
    if (el.kind === "dockfile") return [];
    const dir = el.kind === "project" ? (el.project.missing ? undefined : el.uri) : el.isDir ? el.uri : undefined;
    return dir ? this.listDir(dir, el) : [];
  }

  /**
   * The list is flat, like the Explorer: your projects are right there.
   * Headings only appear for groups and sets that you made yourself.
   */
  private roots(): Node[] {
    const list = this.sorted();
    const out: Node[] = [];
    const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);
    const files = [...this.store.files].sort(byName);
    for (const p of list.filter((x) => x.pinned)) out.push(this.projectNode(p, undefined));
    for (const f of files.filter((x) => x.pinned)) out.push(new DockFileNode(f));
    for (const p of list.filter((x) => !x.pinned && !x.group)) out.push(this.projectNode(p, undefined));
    for (const g of this.store.groups()) out.push(new GroupNode(`group:${g}`, g, list.filter((p) => !p.pinned && p.group === g)));
    for (const f of files.filter((x) => !x.pinned)) out.push(new DockFileNode(f));
    if (this.store.sets.length) out.push(new GroupNode("sets", "Sets", []));
    return out;
  }

  private async listDir(dir: vscode.Uri, parent: Node): Promise<Node[]> {
    const hidden = new Set(cfg().get<string[]>("files.hide", [".git", "node_modules", "__pycache__", ".DS_Store", ".ipynb_checkpoints"]));
    try {
      const entries = (await vscode.workspace.fs.readDirectory(dir))
        .filter(([name]) => !hidden.has(name))
        .sort((a, b) => {
          const ad = a[1] & vscode.FileType.Directory ? 0 : 1;
          const bd = b[1] & vscode.FileType.Directory ? 0 : 1;
          return ad - bd || a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: "base" });
        })
        .slice(0, 3000);
      return entries.map(([name, type]) => new FileNode(vscode.Uri.joinPath(dir, name), (type & vscode.FileType.Directory) !== 0, parent));
    } catch {
      return [];
    }
  }

  // ---------- helpers used by commands ----------

  /** Shows a project in the tree and opens it up so its files are visible. */
  async reveal(projectId: string): Promise<void> {
    const p = this.store.byId(projectId);
    if (!p || !this.view) return;
    let node: Node | undefined;
    for (const r of this.roots()) {
      if (r.kind === "project" && r.project.id === projectId) node = r;
      if (r.kind === "group" && r.key !== "sets") {
        const hit = r.projects.find((x) => x.id === projectId);
        if (hit) node = this.projectNode(hit, r);
      }
      if (node) break;
    }
    if (!node) return;
    try {
      await this.view.reveal(node, { select: true, focus: false, expand: 1 });
    } catch {
      /* the view may not be ready yet */
    }
  }

  async revealFile(fileId: string): Promise<void> {
    const f = this.store.fileById(fileId);
    if (!f || !this.view) return;
    try {
      await this.view.reveal(new DockFileNode(f), { select: true, focus: false });
    } catch {
      /* the view may not be ready yet */
    }
  }

  /** Shows a file or folder inside a project, opening the folders on the way. */
  async revealUri(uri: vscode.Uri, isDir: boolean): Promise<void> {
    const p = this.store.containing(uri);
    if (!p || !this.view) return;
    let top: Node | undefined;
    for (const r of this.roots()) {
      if (r.kind === "project" && r.project.id === p.id) top = r;
      if (r.kind === "group" && r.key !== "sets") {
        const hit = r.projects.find((x) => x.id === p.id);
        if (hit) top = this.projectNode(hit, r);
      }
      if (top) break;
    }
    if (!top || top.kind !== "project") return;
    const rootUri = vscode.Uri.parse(p.uri);
    const rel = uri.path.slice(rootUri.path.length).split("/").filter(Boolean);
    let parent: Node = top;
    let cur = rootUri;
    try {
      for (let i = 0; i < rel.length; i++) {
        cur = vscode.Uri.joinPath(cur, rel[i]);
        const last = i === rel.length - 1;
        const node: FileNode = new FileNode(cur, last ? isDir : true, parent);
        if (last) {
          await this.view.reveal(node, { select: true, focus: false, expand: isDir });
          return;
        }
        parent = node;
      }
      await this.view.reveal(top, { select: true, focus: false, expand: 1 });
    } catch {
      /* the view may not be ready yet */
    }
  }

  selectedProjects(): DockProject[] {
    return (this.view?.selection ?? []).filter((n): n is ProjectNode => n.kind === "project").map((n) => n.project);
  }

  selectedDockFiles(): DockFile[] {
    return (this.view?.selection ?? []).filter((n): n is DockFileNode => n.kind === "dockfile").map((n) => n.file);
  }

  selectedFiles(): FileNode[] {
    return (this.view?.selection ?? []).filter((n): n is FileNode => n.kind === "file");
  }

  rootFor(uri: vscode.Uri): vscode.Uri | undefined {
    const p = this.store.containing(uri);
    return p ? vscode.Uri.parse(p.uri) : undefined;
  }

  // ---------- drag and drop ----------

  handleDrag(source: readonly Node[], data: vscode.DataTransfer): void {
    if (source.every((s) => s.kind === "project")) {
      const nodes = source as ProjectNode[];
      data.set(PROJECTS_MIME, new vscode.DataTransferItem(JSON.stringify(nodes.map((n) => n.project.id))));
      data.set(URI_LIST, new vscode.DataTransferItem(nodes.map((n) => n.uri.toString()).join("\r\n")));
    } else if (source.every((s) => s.kind === "file")) {
      const uris = (source as FileNode[]).map((n) => n.uri.toString());
      data.set(FILES_MIME, new vscode.DataTransferItem(JSON.stringify(uris)));
      data.set(URI_LIST, new vscode.DataTransferItem(uris.join("\r\n")));
    }
  }

  async handleDrop(target: Node | undefined, data: vscode.DataTransfer): Promise<void> {
    const proj = data.get(PROJECTS_MIME);
    if (proj) {
      await this.dropProjects(JSON.parse(await proj.asString()) as string[], target);
      return;
    }
    const files = data.get(FILES_MIME);
    if (files) await this.dropFiles((JSON.parse(await files.asString()) as string[]).map((s) => vscode.Uri.parse(s)), target);
  }

  private async dropProjects(ids: string[], target: Node | undefined): Promise<void> {
    if (!target) {
      // Dropping on empty space: back to the plain list, at the end.
      await this.store.pin(ids, false);
      await this.store.setGroup(ids, undefined);
      return this.store.moveBefore(ids, undefined);
    }
    if (target.kind === "group") {
      if (target.key.startsWith("group:")) return this.store.setGroup(ids, target.key.slice(6));
      return;
    }
    if (target.kind === "set") {
      const merged = Array.from(new Set([...target.set.projectIds, ...ids]));
      return this.store.updateSet(target.set.id, { projectIds: merged });
    }
    if (target.kind === "project") {
      const t = target.project;
      const inSet = target.parent?.kind === "set";
      if (!inSet) {
        if (t.pinned) await this.store.pin(ids, true);
        else await this.store.setGroup(ids, t.group);
        await this.store.moveBefore(ids.filter((i) => i !== t.id), t.id);
      }
    }
  }

  private async dropFiles(sources: vscode.Uri[], target: Node | undefined): Promise<void> {
    let destDir: vscode.Uri | undefined;
    if (target?.kind === "project") destDir = target.project.missing ? undefined : target.uri;
    else if (target?.kind === "file") destDir = target.isDir ? target.uri : parentOf(target.uri);
    if (!destDir) return;

    const moves = sources
      .map((from) => ({ from, to: vscode.Uri.joinPath(destDir as vscode.Uri, baseName(from)) }))
      .filter(({ from, to }) => from.toString() !== to.toString())
      .filter(({ from }) => !(from.scheme === (destDir as vscode.Uri).scheme && isInside((destDir as vscode.Uri).path, from.path)));
    if (moves.length === 0) return;

    if (cfg().get<boolean>("files.confirmMove", true)) {
      const what = moves.length === 1 ? `“${baseName(moves[0].from)}”` : `${moves.length} items`;
      const ok = await confirmAction(`Move ${what} into “${baseName(destDir)}”?`, "Move", destDir.fsPath);
      if (!ok) return;
    }
    const edit = new vscode.WorkspaceEdit();
    for (const m of moves) edit.renameFile(m.from, m.to, { overwrite: false });
    if (!(await vscode.workspace.applyEdit(edit))) vscode.window.showErrorMessage("Could not move. A file with the same name may already exist.");
    this.refresh();
  }
}

/** Colors and a small star for project rows. */
export class ProjectDecorations implements vscode.FileDecorationProvider {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri | vscode.Uri[] | undefined>();
  readonly onDidChangeFileDecorations = this.emitter.event;

  constructor(private readonly store: ProjectStore, private readonly attention: AttentionService) {}

  refresh(): void {
    this.emitter.fire(undefined);
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== "dock-project") return undefined;
    const p = this.store.byId(uri.path.slice(1));
    if (!p) return undefined;
    if (p.missing) return { badge: "!", tooltip: "Folder not found", color: new vscode.ThemeColor("list.errorForeground") };
    const attention = this.attention.needsAttention(p);
    if (!p.pinned && !attention) return undefined;
    return {
      badge: p.pinned ? "★" : undefined,
      tooltip: [p.pinned ? "Pinned" : "", attention ? this.attention.describe(p) : ""].filter(Boolean).join(". "),
      color: attention ? new vscode.ThemeColor("gitDecoration.modifiedResourceForeground") : undefined,
    };
  }
}
