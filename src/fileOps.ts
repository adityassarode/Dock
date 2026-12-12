import * as vscode from "vscode";
import * as path from "path";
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

const BAD_NAME = /[\\:*?"<>|]/;
function validateName(v: string): string | undefined {
  const t = v.trim();
  if (!t) return "Please type a name.";
  if (BAD_NAME.test(t)) return 'These characters are not allowed: \\ : * ? " < > |';
  return undefined;
}

export async function renameItem(tree: ProjectsTree, arg: unknown): Promise<void> {
  const uri = toUri(arg) ?? tree.selectedFiles()[0]?.uri;
  if (!uri) return;
  const name = await vscode.window.showInputBox({ prompt: "New name", value: baseName(uri), validateInput: validateName });
  if (!name || name === baseName(uri)) return;
  const edit = new vscode.WorkspaceEdit();
  edit.renameFile(uri, vscode.Uri.joinPath(parentOf(uri), name.trim()), { overwrite: false });
  if (!(await vscode.workspace.applyEdit(edit))) vscode.window.showErrorMessage("Could not rename. A file with that name may already exist.");
  tree.refresh();
}

export async function trashItems(tree: ProjectsTree, arg: unknown, all?: unknown): Promise<void> {
  const uris = targets(tree, arg, all);
  if (!uris.length) return;
  const what = uris.length === 1 ? `“${baseName(uris[0])}”` : `${uris.length} items`;
  const ok = await vscode.window.showWarningMessage(`Move ${what} to the Trash?`, { modal: true }, "Move to Trash");
  if (ok !== "Move to Trash") return;
  const edit = new vscode.WorkspaceEdit();
  for (const u of uris) edit.deleteFile(u, { recursive: true, ignoreIfNotExists: true });
  await vscode.workspace.applyEdit(edit);
  tree.refresh();
}

export async function copyPath(tree: ProjectsTree, arg: unknown, relative: boolean): Promise<void> {
  const uri = toUri(arg) ?? selectedUri(tree);
  if (!uri) return;
  const root = tree.rootFor(uri);
  const text = relative && root ? path.posix.relative(root.path, uri.path) || "." : uri.scheme === "file" ? uri.fsPath : uri.toString();
  await vscode.env.clipboard.writeText(text);
  vscode.window.setStatusBarMessage("Path copied", 2000);
}
