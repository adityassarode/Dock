import * as vscode from "vscode";
import { baseName, isDirectory } from "./util";

import { FILES_MIME, PROJECTS_MIME, URI_LIST, WS_MIME } from "./mimes";

export class WsNode extends vscode.TreeItem {
  constructor(public readonly folder: vscode.WorkspaceFolder, public readonly index: number) {
    super(folder.name, vscode.TreeItemCollapsibleState.None);
    this.id = folder.uri.toString();
    this.contextValue = index === 0 ? "dockWsPrimary" : "dockWsFolder";
    this.description = index === 0 ? "Primary" : undefined;
    this.iconPath = index === 0
      ? new vscode.ThemeIcon("star-full", new vscode.ThemeColor("charts.yellow"))
      : new vscode.ThemeIcon("folder", new vscode.ThemeColor("charts.blue"));
    this.resourceUri = undefined;
    this.tooltip = new vscode.MarkdownString(
      `**${folder.name}**  \n${folder.uri.fsPath || folder.uri.toString()}` +
        (index === 0 ? "\n\nPrimary folder. Many tools (Python, Claude Code, dbt) use it as their default." : ""),
    );
    this.command = { command: "revealInExplorer", title: "Reveal", arguments: [folder.uri] };
  }
}

export class WorkspaceTree implements vscode.TreeDataProvider<WsNode>, vscode.TreeDragAndDropController<WsNode> {
  readonly dragMimeTypes = [WS_MIME, URI_LIST];
  readonly dropMimeTypes = [WS_MIME, FILES_MIME, PROJECTS_MIME, URI_LIST];
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;

  refresh(): void {
    this.emitter.fire();
  }

  getTreeItem(el: WsNode): vscode.TreeItem {
    return el;
  }

  getChildren(el?: WsNode): WsNode[] {
    if (el) return [];
    return (vscode.workspace.workspaceFolders ?? []).map((f, i) => new WsNode(f, i));
  }

  // ---------- drag and drop ----------

  handleDrag(source: readonly WsNode[], data: vscode.DataTransfer): void {
    data.set(WS_MIME, new vscode.DataTransferItem(JSON.stringify(source.map((s) => s.folder.uri.toString()))));
    data.set(URI_LIST, new vscode.DataTransferItem(source.map((s) => s.folder.uri.toString()).join("\r\n")));
  }

  async handleDrop(target: WsNode | undefined, data: vscode.DataTransfer): Promise<void> {
    const own = data.get(WS_MIME);
    if (own) {
      const uris: string[] = JSON.parse(await own.asString());
      moveFoldersTo(uris, target?.folder.uri.toString());
      return;
    }
    // Folders dragged from Dock's Files view or from the OS.
    const raw = data.get(FILES_MIME) ?? data.get(URI_LIST);
    if (!raw) return;
    const text = await raw.asString();
    let uris: string[];
    try {
      uris = text.trim().startsWith("[") ? JSON.parse(text) : text.split(/\r?\n/).filter(Boolean);
    } catch {
      return;
    }
    const current = vscode.workspace.workspaceFolders ?? [];
    const toAdd: Array<{ uri: vscode.Uri; name: string }> = [];
    for (const s of uris) {
      const uri = vscode.Uri.parse(s);
      if (current.some((f) => f.uri.toString() === uri.toString())) continue;
      if (!(await isDirectory(uri))) continue;
      toAdd.push({ uri, name: baseName(uri) });
    }
    if (toAdd.length === 0) {
      vscode.window.showInformationMessage("Drop a folder here to add it to the workspace.");
      return;
    }
    const at = target ? current.findIndex((f) => f.uri.toString() === target.folder.uri.toString()) : current.length;
    vscode.workspace.updateWorkspaceFolders(at < 0 ? current.length : at, 0, ...toAdd);
  }
}

/** Moves the given folders so they sit before `beforeUri`. No target means "at the end". */
export function moveFoldersTo(uris: string[], beforeUri: string | undefined): void {
  const folders = [...(vscode.workspace.workspaceFolders ?? [])];
  const moving = folders.filter((f) => uris.includes(f.uri.toString()));
  if (moving.length === 0 || (beforeUri && uris.includes(beforeUri))) return;
  const firstOldIndex = folders.indexOf(moving[0]);
  const rest = folders.filter((f) => !moving.includes(f));
  let at = beforeUri ? rest.findIndex((f) => f.uri.toString() === beforeUri) : rest.length;
  if (at < 0) at = rest.length;
  // Dragging down onto an item means "put it after that item".
  const targetOldIndex = beforeUri ? folders.findIndex((f) => f.uri.toString() === beforeUri) : -1;
  if (beforeUri && targetOldIndex > firstOldIndex) at += 1;
  const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  applyOrder(folders, next);
}

/** VS Code only accepts one folder update until the workspace-change event fires. */
export function removeWorkspaceFolders(uris: readonly vscode.Uri[]): boolean {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const selected = new Set(uris.map(u => u.toString()));
  const indices = folders.flatMap((f, i) => selected.has(f.uri.toString()) ? [i] : []);
  if (!indices.length) return false;
  const first = indices[0];
  const range = folders.slice(first, indices[indices.length - 1] + 1);
  const keep = range.filter(f => !selected.has(f.uri.toString())).map(({ uri, name }) => ({ uri, name }));
  return vscode.workspace.updateWorkspaceFolders(first, range.length, ...keep);
}

export function applyOrder(before: vscode.WorkspaceFolder[], after: vscode.WorkspaceFolder[]): boolean {
  let first = -1;
  let last = -1;
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return false;
  const slice = after.slice(first, last + 1).map((f) => ({ uri: f.uri, name: f.name }));
  return vscode.workspace.updateWorkspaceFolders(first, last - first + 1, ...slice);
}

export function moveFolderBy(uri: vscode.Uri, delta: number): void {
  const folders = [...(vscode.workspace.workspaceFolders ?? [])];
  const i = folders.findIndex((f) => f.uri.toString() === uri.toString());
  const j = i + delta;
  if (i < 0 || j < 0 || j >= folders.length) return;
  const next = folders.slice();
  [next[i], next[j]] = [next[j], next[i]];
  applyOrder(folders, next);
}

export function makePrimary(uri: vscode.Uri): void {
  const folders = [...(vscode.workspace.workspaceFolders ?? [])];
  const i = folders.findIndex((f) => f.uri.toString() === uri.toString());
  if (i <= 0) return;
  const next = [folders[i], ...folders.filter((_, k) => k !== i)];
  applyOrder(folders, next);
}

export async function addFolderToWorkspace(uri: vscode.Uri, name?: string): Promise<boolean> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.some((f) => f.uri.toString() === uri.toString())) {
    vscode.window.showInformationMessage(`“${name ?? baseName(uri)}” is already in this workspace.`);
    return false;
  }
  return vscode.workspace.updateWorkspaceFolders(folders.length, 0, { uri, name: name ?? baseName(uri) });
}
