import * as vscode from "vscode";
import { confirmAction } from "./prompts";
import * as path from "path";
import { validateEntryName } from "./core/workspace";
import { ProjectsTree } from "./projectsTree";
import { baseName, parentOf, toUri } from "./util";

const BINARY_BIG = new Set([
  ".pt", ".pth", ".ckpt", ".safetensors", ".onnx", ".gguf", ".bin", ".npy", ".npz", ".pkl",
  ".pickle", ".h5", ".hdf5", ".parquet", ".zip", ".tar", ".gz", ".7z", ".tflite", ".pb", ".iso", ".dmg", ".exe",
]);
const MAX_TEXT_BYTES = 8 * 1024 * 1024;

const fmt = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Opens a file. Very large or binary files ask first, so the editor does not freeze. */
export async function openFile(arg: unknown, preview = true): Promise<void> {
  const uri = toUri(arg);
  if (!uri) return;
  const ext = path.posix.extname(uri.path).toLowerCase();
  try {
    const st = await vscode.workspace.fs.stat(uri);
    if (BINARY_BIG.has(ext) || st.size > MAX_TEXT_BYTES) {
      const pick = await vscode.window.showInformationMessage(
        `${baseName(uri)} is ${fmt(st.size)}. It may not open well in the editor.`,
        "Reveal in File Explorer",
        "Open Anyway",
      );
      if (pick === "Reveal in File Explorer") await vscode.commands.executeCommand("revealFileInOS", uri);
      if (pick !== "Open Anyway") return;
    }
  } catch {
    vscode.window.showWarningMessage(`Cannot open ${baseName(uri)}. It may have been moved or deleted.`);
    return;
  }
  await vscode.commands.executeCommand("vscode.open", uri, { preview });
}

function selectedUri(tree: ProjectsTree): vscode.Uri | undefined {
  return toUri(tree.view?.selection?.[0]);
}

/** Targets of a command: the whole selection when there is one, otherwise the clicked item. */
export function targets(tree: ProjectsTree, arg: unknown, all?: unknown): vscode.Uri[] {
  const list = Array.isArray(all) ? (all as unknown[]).map(toUri).filter((u): u is vscode.Uri => !!u) : [];
  if (list.length) return list;
  const one = toUri(arg);
  if (one) return [one];
  return tree.selectedFiles().map((n) => n.uri);
}

function validateName(value: string): string | undefined {
  if (/[\/]/.test(value)) return "Enter a name without folder separators.";
  return validateEntryName(value, "file").error;
}

export async function renameItem(tree: ProjectsTree, arg: unknown): Promise<void> {
  const uri = toUri(arg) ?? tree.selectedFiles()[0]?.uri;
  if (!uri) return;
  const name = await vscode.window.showInputBox({ prompt: "New name", value: baseName(uri), validateInput: validateName });
  if (!name || validateName(name) || name.trim() === baseName(uri)) return;
  const edit = new vscode.WorkspaceEdit();
  edit.renameFile(uri, vscode.Uri.joinPath(parentOf(uri), name.trim()), { overwrite: false });
  if (!(await vscode.workspace.applyEdit(edit))) vscode.window.showErrorMessage("Could not rename. A file with that name may already exist.");
  tree.refresh();
}

export async function trashItems(tree: ProjectsTree, arg: unknown, all?: unknown): Promise<void> {
  // A mixed tree selection may also contain a saved project or a file shortcut.
  // Neither is a child file to delete from disk.
  const isChild = (item: unknown) => (item as { kind?: string } | undefined)?.kind === "file";
  if (arg && !isChild(arg)) return;
  const selected = Array.isArray(all) && all.length ? all.filter(isChild).map(toUri) :
    arg ? [toUri(arg)] : tree.selectedFiles().map(n => n.uri);
  const unique = new Map<string, vscode.Uri>();
  for (const uri of selected) {
    if (!uri) continue;
    const root = tree.rootFor(uri);
    if (root && root.toString() !== uri.toString()) unique.set(uri.toString(), uri);
  }
  const uris = [...unique.values()].filter(u =>
    ![...unique.values()].some(parent => parent !== u && u.scheme === parent.scheme &&
      u.authority === parent.authority && u.path.startsWith(parent.path + "/")));
  if (!uris.length) return;
  const what = uris.length === 1 ? `“${baseName(uris[0])}”` : `${uris.length} items`;
  if (!await confirmAction(`Move ${what} to the Trash?`, "Move to Trash", uris.map(u => u.fsPath).join(" · "))) return;
  const dirty = vscode.workspace.textDocuments.some(doc => doc.isDirty && uris.some(uri =>
    uri.scheme === doc.uri.scheme && uri.authority === doc.uri.authority &&
    (doc.uri.path === uri.path || doc.uri.path.startsWith(uri.path + "/"))));
  if (dirty) {
    void vscode.window.showWarningMessage("Save or discard edits in the selected files before moving them to the Trash.");
    return;
  }
  try {
    for (const uri of uris) await vscode.workspace.fs.delete(uri, { recursive: true, useTrash: true });
  } finally {
    tree.refresh();
  }
}

export async function copyPath(tree: ProjectsTree, arg: unknown, relative: boolean): Promise<void> {
  const uri = toUri(arg) ?? selectedUri(tree);
  if (!uri) return;
  const root = tree.rootFor(uri);
  const text = relative && root ? path.posix.relative(root.path, uri.path) || "." : uri.scheme === "file" ? uri.fsPath : uri.toString();
  await vscode.env.clipboard.writeText(text);
  vscode.window.setStatusBarMessage("Path copied", 2000);
}
