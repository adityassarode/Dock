import * as vscode from "vscode";
import { collidesWith, COMMON_EXTENSIONS, createTarget, needsExtension, opensAsText, validateEntryName } from "./core/workspace";
import { DockLocations } from "./locations";
import { log } from "./log";
import { ProjectsTree } from "./projectsTree";
import { ProjectStore } from "./store";
import { baseName, displayPath, isLocal, parentOf, toUri } from "./util";

/** Where a new item will be created, and a short way to say so. */
interface Destination {
  uri: vscode.Uri;
  /** For the prompt, for example "Agentic AI / src". */
  label: string;
  /** True when the folder is Dock's own workspace location and not part of a project. */
  isLocation: boolean;
}

const BTN_CHANGE = "Choose a different location";

/**
 * New File and New Folder.
 *  - Right-click a project or folder, or use the small buttons on it: created there.
 *  - The buttons at the top of Dock, the command palette and the blank row: created in the Dock workspace location
 *    (Documents/Dock by default), whatever is selected. The first time, Dock asks the person to confirm it.
 * The place is always shown in the prompt, and can be changed there.
 */
export class NewItems {
  constructor(
    private readonly store: ProjectStore,
    private readonly tree: ProjectsTree,
    private readonly locations: DockLocations,
  ) {}

  async create(kind: "file" | "folder", arg?: unknown): Promise<void> {
    try {
      const dest = await this.resolve(arg);
      if (!dest) return;
      const answer = await this.askName(kind, dest);
      if (!answer) return;
      await this.make(kind, answer.dest, answer.name);
    } catch (e) {
      log.error(`new ${kind}`, e);
      vscode.window.showErrorMessage(`Dock could not create the ${kind}: ${(e as Error).message}`);
    }
  }

  // -------------------------------------------------------------- where

  private async describe(uri: vscode.Uri): Promise<Destination> {
    const p = this.store.containing(uri);
    if (p) {
      const root = vscode.Uri.parse(p.uri);
      const rel = uri.path.slice(root.path.length).replace(/^\//, "");
      return { uri, label: rel ? `${p.name} / ${rel.replace(/\//g, " / ")}` : p.name, isLocation: false };
    }
    return { uri, label: displayPath(uri), isLocation: false };
  }

  private async asDirectory(u: vscode.Uri): Promise<vscode.Uri> {
    try {
      const st = await vscode.workspace.fs.stat(u);
      return st.type & vscode.FileType.Directory ? u : parentOf(u);
    } catch {
      return parentOf(u);
    }
  }

  private async resolve(arg?: unknown): Promise<Destination | undefined> {
    // Something the person clicked (a project, a folder, a file): create there.
    if (createTarget(arg) === "clicked-item") {
      const node = arg as { kind?: string; project?: { missing?: boolean; name: string; uri: string } };
      if (node.kind === "project" && node.project) {
        if (node.project.missing) {
          vscode.window.showWarningMessage(`“${node.project.name}” cannot be found. Find it again first.`);
          return undefined;
        }
        return this.describe(vscode.Uri.parse(node.project.uri));
      }
      const u = toUri(arg);
      if (u) return this.describe(await this.asDirectory(u));
    }
    // Everything else (the buttons at the top, the command palette, the blank row): the Dock workspace location.
    // The first time, Dock explains it and asks the person to confirm or change it.
    const loc = await this.locations.resolveDefaultForUse();
    if (!loc) return undefined;
    return { uri: vscode.Uri.file(loc.path), label: `${this.locations.label(loc)} (Dock workspace)`, isLocation: true };
  }

  private async chooseOther(current: Destination): Promise<Destination | undefined> {
    type Item = vscode.QuickPickItem & { dest?: () => Promise<Destination | undefined> };
    const items: Item[] = [];
    const projects = this.store.projects.filter((p) => !p.missing);
    if (projects.length) {
      items.push({ label: "Projects", kind: vscode.QuickPickItemKind.Separator });
      for (const p of projects) {
        const u = vscode.Uri.parse(p.uri);
        items.push({ label: `$(root-folder) ${p.name}`, description: displayPath(u), dest: async () => this.describe(u) });
      }
    }
    const locs = this.locations.list();
    items.push({ label: "Dock workspace locations", kind: vscode.QuickPickItemKind.Separator });
    for (const l of locs) {
      items.push({
        label: `${l.isDefault ? "$(star-full)" : "$(folder)"} ${this.locations.label(l)}`,
        description: l.isDefault ? "Default" : "",
        dest: async () => {
          const err = await this.locations.ensureFolder(l.path);
          if (err) {
            vscode.window.showErrorMessage(err);
            return undefined;
          }
          return { uri: vscode.Uri.file(l.path), label: `${this.locations.label(l)} (Dock workspace)`, isLocation: true };
        },
      });
    }
    items.push({ label: "", kind: vscode.QuickPickItemKind.Separator });
    items.push({
      label: "$(folder-opened) Browse for a folder…",
      dest: async () => {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: "Create here", defaultUri: current.uri });
        return picked?.[0] ? this.describe(picked[0]) : undefined;
      },
    });
    const pick = await vscode.window.showQuickPick(items, { placeHolder: `Now creating in ${current.label}. Pick another place.`, matchOnDescription: true });
    return pick?.dest ? pick.dest() : undefined;
  }

  // -------------------------------------------------------------- the name

  /** Why a name cannot be used here, looking at what is already in the folder. Case differences count as the same name. */
  private async existing(dest: vscode.Uri, segments: string[]): Promise<string | undefined> {
    let dir = dest;
    for (let i = 0; i < segments.length; i++) {
      let entries: Array<[string, vscode.FileType]>;
      try {
        entries = await vscode.workspace.fs.readDirectory(dir);
      } catch {
        return undefined; // the folder does not exist yet, so nothing below it can collide
      }
      const hit = collidesWith(entries.map((e) => e[0]), segments[i]);
      if (!hit) return undefined;
      const isDir = !!((entries.find((e) => e[0] === hit) as [string, vscode.FileType])[1] & vscode.FileType.Directory);
      const caseNote = hit !== segments[i] ? " Names are compared without upper and lower case." : "";
      if (i === segments.length - 1) return `${isDir ? "A folder" : "A file"} named “${hit}” already exists here.${caseNote}`;
      if (!isDir) return `“${hit}” is a file, so “${segments[i + 1]}” cannot go inside it.${caseNote}`;
      dir = vscode.Uri.joinPath(dir, hit);
    }
    return undefined;
  }

  private askName(kind: "file" | "folder", start: Destination): Promise<{ name: string; dest: Destination } | undefined> {
    return new Promise((resolve) => {
      let dest = start;
      let accepted = false;
      let switching = false;
      let seq = 0;
      const box = vscode.window.createInputBox();
      const retitle = (): void => {
        box.title = `New ${kind === "file" ? "File" : "Folder"}`;
        box.prompt = `In ${dest.label}`;
      };
      retitle();
      box.placeholder = kind === "file" ? "example.txt  (use docs/notes.md to make a folder too)" : "folder-name";
      box.buttons = [{ iconPath: new vscode.ThemeIcon("folder-opened"), tooltip: BTN_CHANGE }];

      const validate = async (value: string): Promise<boolean> => {
        const mine = ++seq;
        if (!value.trim()) {
          box.validationMessage = undefined; // do not nag before they type
          return false;
        }
        const check = validateEntryName(value, kind, { destination: isLocal(dest.uri) ? dest.uri.fsPath : undefined });
        let problem = check.error;
        if (!problem) problem = await this.existing(dest.uri, check.segments);
        if (mine !== seq) return false; // a newer keystroke is being checked
        box.validationMessage = problem ? { message: problem, severity: vscode.InputBoxValidationSeverity.Error } : undefined;
        return !problem;
      };
      box.onDidChangeValue((v) => void validate(v));
      box.onDidAccept(async () => {
        if (!box.value.trim()) {
          box.validationMessage = { message: `Enter a ${kind} name.`, severity: vscode.InputBoxValidationSeverity.Error };
          return;
        }
        if (!(await validate(box.value))) return;
        let name = kind === "folder" ? box.value.trim().replace(/\/+$/, "") : box.value.trim();
        if (kind === "file" && needsExtension(name)) {
          switching = true;
          box.hide();
          const ext = await this.askExtension(name);
          switching = false;
          if (ext === undefined) return resolve(undefined);
          name += ext;
          const check = validateEntryName(name, kind, { destination: isLocal(dest.uri) ? dest.uri.fsPath : undefined });
          const problem = check.error ?? (await this.existing(dest.uri, check.segments));
          if (problem) {
            vscode.window.showErrorMessage(problem);
            return resolve(undefined);
          }
        }
        accepted = true;
        box.hide();
        resolve({ name, dest });
      });
      box.onDidTriggerButton(async () => {
        switching = true;
        box.hide();
        const other = await this.chooseOther(dest);
        switching = false;
        if (other) dest = other;
        retitle();
        box.show();
        void validate(box.value);
      });
      box.onDidHide(() => {
        if (switching) return;
        box.dispose();
        if (!accepted) resolve(undefined);
      });
      box.show();
    });
  }

  /** The name has no extension. Ask which one, or keep it as typed. Undefined means the person cancelled. */
  private async askExtension(name: string): Promise<string | undefined> {
    type Item = vscode.QuickPickItem & { ext: string };
    const items: Item[] = [
      ...COMMON_EXTENSIONS.map((e) => ({ label: `${name}${e.ext}`, description: e.label, ext: e.ext })),
      { label: `$(close) Keep “${name}” without an extension`, ext: "" },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: `“${name}” has no extension. Which type of file is it?`, title: "Choose a file type" });
    return pick?.ext;
  }

  // -------------------------------------------------------------- do it

  private async make(kind: "file" | "folder", dest: Destination, name: string): Promise<void> {
    const check = validateEntryName(name, kind, { destination: isLocal(dest.uri) ? dest.uri.fsPath : undefined });
    if (check.error) {
      vscode.window.showErrorMessage(check.error);
      return;
    }
    const target = vscode.Uri.joinPath(dest.uri, ...check.segments);
    try {
      // Look once more right before writing: another program may have made it while the person was typing.
      const clash = await this.existing(dest.uri, check.segments);
      if (clash) {
        vscode.window.showErrorMessage(clash);
        return;
      }
      if (kind === "folder") {
        await vscode.workspace.fs.createDirectory(target);
      } else {
        if (check.segments.length > 1) await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(dest.uri, ...check.segments.slice(0, -1)));
        const edit = new vscode.WorkspaceEdit();
        edit.createFile(target, { ignoreIfExists: false });
        if (!(await vscode.workspace.applyEdit(edit))) {
          vscode.window.showErrorMessage(`Could not create ${baseName(target)}. It may already exist, or the folder may be read-only.`);
          return;
        }
      }
    } catch (e) {
      const code = (e as { code?: string }).code;
      vscode.window.showErrorMessage(code === "NoPermissions" ? `Dock is not allowed to create that in ${dest.label}.` : `Dock could not create it: ${(e as Error).message}`);
      return;
    }

    // Show it in Dock right away.
    const inProject = this.store.containing(target);
    if (inProject) {
      this.tree.refresh();
      await this.tree.revealUri(target, kind === "folder");
    } else if (kind === "folder") {
      const [added] = await this.store.addMany([target]);
      this.tree.refresh();
      if (added) await this.tree.reveal(added.id);
    } else {
      const [added] = await this.store.addFiles([target]);
      this.tree.refresh();
      if (added) await this.tree.revealFile(added.id);
    }
    vscode.window.setStatusBarMessage(`Created ${check.segments.join("/")} in ${dest.label}`, 4000);
    if (kind === "file" && opensAsText(baseName(target))) await vscode.commands.executeCommand("vscode.open", target);
  }
}
