import { matchesProject, filters } from "./core/workflows";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { randomUUID } from "crypto";
import * as vscode from "vscode";
import { confirmAction } from "./prompts";
import { AttentionService } from "./attention";
import { suggestRunCommands } from "./core/detect";
import { findCleanable } from "./core/cleanup";
import { discoverProjects, existingCommonRoots, expandHome } from "./core/discovery";
import { cloneRepo, gitRemoteUrl } from "./core/git";
import { parseProjectManager, projectManagerFiles } from "./core/importers";
import { excludePatterns, findHeavyFolders, formatBytes } from "./core/perf";
import { repoNameFromUrl, webLinks } from "./core/remote";
import { runSafetyCheck } from "./core/safety";
import { workspaceFileContent } from "./core/sets";
import { templateFiles, TemplateKind } from "./core/templates";
import { DockFile, DockProject, DockSet, EnvInfo, OpenMode, RunCommand } from "./core/types";
import { log } from "./log";
import { NotificationService } from "./notifications";
import { ProjectsTree } from "./projectsTree";
import { SafetyDiagnostics } from "./safetyView";
import { ProjectStore } from "./store";
import { TerminalService } from "./terminals";
import { addFolderToWorkspace } from "./workspaceTree";
import { baseName, cfg, displayPath, isDirectory, isLocal, relativeTime, resolveDir } from "./util";

export class Ops {
  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly store: ProjectStore,
    private readonly terminals: TerminalService,
    private readonly tree: ProjectsTree,
    private readonly attention: AttentionService,
    private readonly safety: SafetyDiagnostics,
    private readonly notifications: NotificationService,
  ) {}

  // ================================================================ open

  /** Opens a project. This never happens by surprise: you always choose the window. */
  async open(p: DockProject, mode: OpenMode = "thisWindow"): Promise<void> {
    const uri = vscode.Uri.parse(p.uri);
    if (isLocal(uri) && !fs.existsSync(uri.fsPath)) {
      await this.store.update(p.id, { missing: true });
      const pick = await vscode.window.showWarningMessage(`“${p.name}” cannot be found. It may have been moved or deleted.`, "Relink…", "Remove from Dock");
      if (pick === "Relink…") await this.relink(p);
      if (pick === "Remove from Dock") await this.remove(p);
      return;
    }
    await this.store.markOpened(p.id);
    if (mode === "workspace") {
      await addFolderToWorkspace(uri, p.name);
      return;
    }
    const empty = !(vscode.workspace.workspaceFolders?.length);
    const reuse = mode === "thisWindow" || (empty && cfg().get<boolean>("reuseEmptyWindow", true));
    await vscode.commands.executeCommand("vscode.openFolder", uri, { forceNewWindow: !reuse, forceReuseWindow: reuse });
  }

  // ================================================================ add

  /** Adds folders (as projects) and files (as single files). They show up in the list right away. */
  async addUris(uris: vscode.Uri[]): Promise<DockProject[]> {
    const folders: vscode.Uri[] = [];
    const files: vscode.Uri[] = [];
    for (const u of uris) ((await isDirectory(u)) ? folders : files).push(u);
    const projects = await this.store.addMany(folders);
    const added = await this.store.addFiles(files);
    const total = projects.length + added.length;
    const first = projects[0]?.name ?? added[0]?.name;
    if (total === 0) vscode.window.setStatusBarMessage("Already in Dock", 3000);
    else vscode.window.setStatusBarMessage(total === 1 ? `Added “${first}” to Dock` : `Added ${total} items to Dock`, 3000);
    void this.attention.refresh(true);
    const target = projects[0] ?? (folders.length === 1 ? this.store.byUri(folders[0]) : undefined);
    if (target) setTimeout(() => void this.tree.reveal(target.id), 150);
    else if (added[0]) setTimeout(() => void this.tree.revealFile(added[0].id), 150);
    return projects;
  }

  async addMenu(): Promise<void> {
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(f => !this.store.byUri(f.uri));
    const pick = await vscode.window.showQuickPick(
      [
        ...(folders.length ? [{
          label: folders.length === 1 ? "$(folder-opened) Add Open Folder" : "$(folder-opened) Add Open Folders…",
          description: folders.map(f => f.name).join(", "), v: "current",
        }] : []),
        { label: "$(folder) Add Folder…", description: "Browse folders on disk", v: "folder" },
        { label: "$(file) Add File…", description: "One file, without its folder", v: "file" },
        { label: "$(search) Find My Projects…", description: "Look in the usual places", v: "find" },
        { label: "$(repo-clone) Add from Git URL…", description: "Clone a repository and add it", v: "clone" },
        { label: "$(new-folder) New Project…", description: "Create a new folder", v: "new" },
      ],
      { title: "Add to Dock", placeHolder: "Choose a folder, file or project source" },
    );
    if (pick?.v === "current") await this.addCurrent();
    else if (pick?.v === "folder") await this.addFolderDialog();
    else if (pick?.v === "file") await this.addFileDialog();
    else if (pick?.v === "find") await this.findProjects();
    else if (pick?.v === "clone") await this.cloneRepo();
    else if (pick?.v === "new") await this.newProject();
  }

  async addFileDialog(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: true, openLabel: "Add to Dock", title: "Add files to Dock" });
    if (picked?.length) await this.addUris(picked);
  }

  async addCurrentFile(): Promise<void> {
    const doc = vscode.window.activeTextEditor?.document;
    if (!doc || doc.isUntitled) {
      vscode.window.showInformationMessage("Open a saved file first, then add it to Dock.");
      return;
    }
    await this.addUris([doc.uri]);
  }

  // ---- single files in the list

  async openDockFile(f: DockFile, side = false): Promise<void> {
    const uri = vscode.Uri.parse(f.uri);
    if (isLocal(uri) && !fs.existsSync(uri.fsPath)) {
      const pick = await vscode.window.showWarningMessage(`“${f.name}” cannot be found. It may have been moved or deleted.`, "Remove from Dock");
      if (pick) await this.removeDockFile(f);
      return;
    }
    await this.store.markFileOpened(f.id);
    await vscode.commands.executeCommand("vscode.open", uri, { preview: false, viewColumn: side ? vscode.ViewColumn.Beside : undefined });
  }

  async removeDockFile(f: DockFile): Promise<void> {
    const removed = await this.store.removeFile(f.id);
    if (!removed) return;
    const pick = await vscode.window.showInformationMessage(`Removed “${f.name}” from Dock. The file is not touched.`, "Undo");
    if (pick === "Undo") await this.store.addFiles([vscode.Uri.parse(f.uri)]);
  }

  // ================================================================ clone

  async cloneRepo(): Promise<void> {
    const url = await vscode.window.showInputBox({
      prompt: "Paste the link of the git repository",
      placeHolder: "https://github.com/owner/project.git",
      validateInput: (v) => (repoNameFromUrl(v) ? undefined : "Please paste a repository link."),
    });
    if (!url) return;
    const name = repoNameFromUrl(url) as string;
    const roots = cfg().get<string[]>("watchedRoots", []);
    const parent = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
      openLabel: "Clone Here",
      title: "Where should the project be saved?",
      defaultUri: vscode.Uri.file(roots[0] ? path.resolve(expandHome(roots[0])) : existingCommonRoots()[0] ?? os.homedir()),
    });
    if (!parent?.[0]) return;
    const target = path.join(parent[0].fsPath, name);
    if (fs.existsSync(target)) {
      vscode.window.showErrorMessage(`There is already a folder called “${name}” there.`);
      return;
    }
    const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Cloning ${name}…` }, () => cloneRepo(url.trim(), target));
    if (result.ok) {
      await this.addUris([vscode.Uri.file(target)]);
      return;
    }
    log.info(`clone failed: ${result.error ?? "unknown"}`);
    const pick = await vscode.window.showErrorMessage(
      `Dock could not clone it${result.error ? `: ${result.error}` : "."} If the repository is private, you may need to sign in.`,
      "Clone in Terminal",
    );
    if (pick !== "Clone in Terminal") return;
    const terminal = vscode.window.createTerminal({ name: `Clone ${name}`, cwd: parent[0] });
    terminal.show();
    terminal.sendText(`git clone "${url.trim()}"`, true);
    // When the clone finishes, add the folder by itself.
    const started = Date.now();
    const timer = setInterval(() => {
      if (fs.existsSync(path.join(target, ".git"))) {
        clearInterval(timer);
        void this.addUris([vscode.Uri.file(target)]);
      } else if (Date.now() - started > 10 * 60_000) clearInterval(timer);
    }, 2000);
  }

  async addFolderDialog(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: true,
      openLabel: "Add to Dock",
      title: "Add folders to Dock",
    });
    if (picked?.length) await this.addUris(picked);
  }

  async addCurrent(): Promise<void> {
    const open = vscode.workspace.workspaceFolders ?? [];
    const folders = open.filter(f => !this.store.byUri(f.uri));
    if (open.length && !folders.length) {
      vscode.window.setStatusBarMessage("All open folders are already in Dock.", 3000);
      return;
    }
    if (folders.length === 0) {
      const pick = await vscode.window.showInformationMessage("No folder is open. Add a folder from your computer instead?", "Add Folder…");
      if (pick) await this.addFolderDialog();
      return;
    }
    if (folders.length === 1) {
      await this.addUris([folders[0].uri]);
      return;
    }
    const chosen = await vscode.window.showQuickPick(
      folders.map((f) => ({ label: f.name, description: displayPath(f.uri), picked: true, uri: f.uri })),
      { canPickMany: true, placeHolder: "Choose the folders to add to Dock" },
    );
    if (chosen?.length) await this.addUris(chosen.map((c) => c.uri));
  }

  async newProject(): Promise<void> {
    const name = await vscode.window.showInputBox({
      prompt: "Project name",
      placeHolder: "my-project",
      validateInput: (v) => (/^[\w][\w .-]*$/.test(v.trim()) ? undefined : "Use letters, numbers, spaces, dash, dot or underscore."),
    });
    if (!name) return;
    const roots = cfg().get<string[]>("watchedRoots", []);
    const parent = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
      openLabel: "Create Here",
      title: "Where should the project be created?",
      defaultUri: vscode.Uri.file(roots[0] ? path.resolve(expandHome(roots[0])) : existingCommonRoots()[0] ?? os.homedir()),
    });
    if (!parent?.[0]) return;
    const template = await vscode.window.showQuickPick(
      [
        { label: "$(folder) Empty folder", description: "Nothing inside", v: "empty" as TemplateKind },
        { label: "$(symbol-method) Node.js starter", description: "package.json, README, .gitignore, .env.example", v: "node" as TemplateKind },
        { label: "$(symbol-misc) Python starter", description: "README, .gitignore, requirements.txt, .env.example", v: "python" as TemplateKind },
      ],
      { placeHolder: "Choose a starting point" },
    );
    if (!template) return;

    const root = vscode.Uri.joinPath(parent[0], name.trim());
    try {
      await vscode.workspace.fs.stat(root);
      vscode.window.showErrorMessage(`“${name}” already exists in that folder.`);
      return;
    } catch {
      /* does not exist: good */
    }
    await vscode.workspace.fs.createDirectory(root);
    const enc = new TextEncoder();
    for (const [rel, text] of Object.entries(templateFiles(template.v, name.trim()))) {
      await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, rel), enc.encode(text));
    }
    const [project] = await this.store.addMany([root]);
    if (project) void this.tree.reveal(project.id);
    const actions = template.v === "python" ? ["Open in This Window", "Open in New Window", "Create .venv"] : ["Open in This Window", "Open in New Window"];
    const pick = await vscode.window.showInformationMessage(`Created “${name.trim()}” and added it to Dock.`, ...actions);
    if (!project) return;
    if (pick === "Open in This Window") await this.open(project, "thisWindow");
    if (pick === "Open in New Window") await this.open(project, "newWindow");
    if (pick === "Create .venv") {
      await this.terminals.open({ cwd: root, project, command: `${process.platform === "win32" ? "python" : "python3"} -m venv .venv` });
    }
  }

  // ================================================================ find / import

  async scanWatched(silent: boolean): Promise<number> {
    const roots = cfg().get<string[]>("watchedRoots", []);
    if (roots.length === 0) return 0;
    const found = await discoverProjects(roots, cfg().get<number>("scanDepth", 3));
    const fresh = found.filter((f) => !this.store.ignored.includes(vscode.Uri.file(f).toString()));
    const added = await this.store.addMany(fresh.map((f) => vscode.Uri.file(f)), { auto: true });
    if (!silent) vscode.window.setStatusBarMessage(added.length ? `Dock found ${added.length} new project${added.length === 1 ? "" : "s"}` : "No new projects found", 4000);
    return added.length;
  }

  /** Set by the extension. Opens the Find Projects page. */
  openFindProjects: () => void = () => undefined;

  /** Looks for projects on this computer. See findProjects.ts. */
  async findProjects(): Promise<void> {
    this.openFindProjects();
  }

  async addWatchedFolder(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: true, openLabel: "Watch This Folder", title: "A folder that contains your projects" });
    if (!picked?.length) return;
    const roots = new Set(cfg().get<string[]>("watchedRoots", []));
    picked.forEach((p) => roots.add(p.fsPath));
    await cfg().update("watchedRoots", Array.from(roots), vscode.ConfigurationTarget.Global);
    const n = await this.scanWatched(true);
    vscode.window.showInformationMessage(n ? `Dock will keep this folder up to date. Added ${n} project${n === 1 ? "" : "s"} now.` : "Dock will keep this folder up to date. No projects found inside it yet.");
  }

  async importProjectManager(): Promise<void> {
    const files = projectManagerFiles(process.platform, os.homedir(), process.env.APPDATA).filter((f) => fs.existsSync(f));
    let paths: Array<{ name: string; path: string }> = [];
    for (const f of files) paths.push(...parseProjectManager(fs.readFileSync(f, "utf8")));
    if (files.length === 0) {
      const pick = await vscode.window.showInformationMessage("Dock could not find a Project Manager list on this computer.", "Choose projects.json…");
      if (!pick) return;
      const chosen = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ["json"] }, openLabel: "Import" });
      if (!chosen?.[0]) return;
      paths = parseProjectManager(new TextDecoder().decode(await vscode.workspace.fs.readFile(chosen[0])));
    }
    const unique = new Map(paths.map((p) => [p.path, p] as const));
    const present = [...unique.values()].filter((p) => fs.existsSync(p.path));
    if (present.length === 0) {
      vscode.window.showInformationMessage("No Project Manager projects were found to import.");
      return;
    }
    const names = new Map(present.map((p) => [vscode.Uri.file(p.path).toString(), p.name] as const));
    const added = await this.store.addMany(present.map((p) => vscode.Uri.file(p.path)), { names });
    const skipped = unique.size - present.length;
    vscode.window.showInformationMessage(`Imported ${added.length} project${added.length === 1 ? "" : "s"} from Project Manager.${skipped ? ` ${skipped} folder${skipped === 1 ? " was" : "s were"} not found on this computer.` : ""}`);
  }

  // ================================================================ switch

  private recent(): DockProject[] {
    return [...this.store.projects].sort((a, b) => (b.lastOpened ?? "").localeCompare(a.lastOpened ?? ""));
  }

  async pickProject(placeholder = "Choose a project"): Promise<DockProject | undefined> {
    const items = this.recent().map((p) => ({ label: p.name, description: displayPath(vscode.Uri.parse(p.uri)), p }));
    return (await vscode.window.showQuickPick(items, { placeHolder: placeholder, matchOnDescription: true }))?.p;
  }

  async quickSwitch(): Promise<void> {
    if (this.store.projects.length === 0 && this.store.files.length === 0) {
      const pick = await vscode.window.showInformationMessage("Dock is empty. Add your first project.", "Add Folder…", "Find My Projects");
      if (pick === "Add Folder…") await this.addFolderDialog();
      if (pick === "Find My Projects") await this.findProjects();
      return;
    }
    type Item = vscode.QuickPickItem & { p?: DockProject; f?: DockFile };
    const qp = vscode.window.createQuickPick<Item>();
    qp.placeholder = "Search names, paths, notes or next steps";
    qp.title = "Switch Project   " + filters.join("  ");
    qp.matchOnDescription = true;
    qp.matchOnDetail = true;
    const current = this.store.current()?.id;
    const flags = new Map<string, string[]>();
    const build = (p: DockProject): Item => {
      const st = this.attention.stateOf(p);
      const pause = this.store.pauseFor(p.id, st.branch);
      flags.set(p.id, [pause ? "@paused" : "", st.status?.dirty ? "@dirty" : "", st.status?.ahead ? "@unpushed" : "",
        p.missing ? "@missing" : "", this.terminals.hasTerminal(p.id) ? "@terminal" : ""].filter(Boolean));
      const pending = this.attention.describe(p);
      const parts = [st.branch, pending ? `● ${pending}` : "", p.lastOpened ? relativeTime(p.lastOpened) : ""].filter(Boolean);
      return {
        label: `${p.pinned ? "$(pinned) " : ""}${p.name}${p.id === current ? "  (open now)" : ""}`,
        description: parts.join("  ·  "),
        detail: [pause?.step, p.note, displayPath(vscode.Uri.parse(p.uri)), pause?.file].filter(Boolean).join(" · "),
        p,
        buttons: [
          ...(pause ? [{ iconPath: new vscode.ThemeIcon("history"), tooltip: "Resume Project" }] : []),
          { iconPath: new vscode.ThemeIcon("multiple-windows"), tooltip: "Open in New Window" },
          { iconPath: new vscode.ThemeIcon("terminal"), tooltip: "Open Terminal Here" },
          { iconPath: new vscode.ThemeIcon("add"), tooltip: "Add to Workspace" },
        ],
      };
    };
    // Most recently used first, like Alt+Tab. The project you are in goes last.
    const list = this.recent();
    const items: Item[] = [...list.filter((p) => p.id !== current), ...list.filter((p) => p.id === current)].map(build);
    if (this.store.files.length) {
      items.push({ label: "Files", kind: vscode.QuickPickItemKind.Separator });
      for (const f of this.store.files) items.push({ label: `$(file) ${f.name}`, description: "file", detail: displayPath(vscode.Uri.parse(f.uri)), f });
    }
    qp.items = items;
    qp.onDidChangeValue(query => {
      const filtered = query.toLowerCase().split(/\s+/).some(t => filters.includes(t));
      qp.items = filtered ? items.filter(i => i.p && matchesProject(query, flags.get(i.p.id) ?? [],
        [i.p.name, i.detail, i.description])).map(i => ({ ...i, alwaysShow: true })) : items;
    });
    qp.onDidAccept(() => {
      const sel = qp.selectedItems[0];
      qp.hide();
      if (sel?.p) void this.open(sel.p, "thisWindow");
      else if (sel?.f) void this.openDockFile(sel.f);
    });
    qp.onDidTriggerItemButton(({ item, button }) => {
      qp.hide();
      if (!item.p) return;
      if (button.tooltip === "Resume Project") void vscode.commands.executeCommand("dock.resume", { project: item.p });
      else if (button.tooltip === "Open in New Window") void this.open(item.p, "newWindow");
      else if (button.tooltip === "Open Terminal Here") void this.terminals.open({ cwd: vscode.Uri.parse((item.p as DockProject).uri), project: item.p });
      else void this.open(item.p, "workspace");
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }

  // ================================================================ terminal, commands, start

  async terminalHere(uri?: vscode.Uri): Promise<void> {
    const target = uri ?? vscode.window.activeTextEditor?.document.uri ?? vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!target) {
      vscode.window.showInformationMessage("Open a folder first, or right-click a folder in Dock.");
      return;
    }
    await this.terminals.open({ cwd: await resolveDir(target) });
  }

  private async projectOr(p?: DockProject, placeholder?: string): Promise<DockProject | undefined> {
    return p ?? this.store.current() ?? this.pickProject(placeholder);
  }

  async setEnvironment(arg?: DockProject): Promise<void> {
    const p = await this.projectOr(arg, "Set the environment for which project?");
    if (!p) return;
    const detected = p.env.kind === "none" ? "none found" : (p.env.name ?? p.env.kind);
    const pick = await vscode.window.showQuickPick(
      [
        { label: "$(sync) Use auto-detected", description: detected, v: "auto" },
        { label: "$(folder) Choose a virtual environment folder…", v: "venv" },
        { label: "$(package) Conda environment by name…", v: "conda" },
        { label: "$(symbol-misc) Pixi", v: "pixi" },
        { label: "$(symbol-misc) Poetry", v: "poetry" },
        { label: "$(circle-slash) No environment", v: "none" },
      ],
      { placeHolder: `Python environment for ${p.name}. Dock activates it in its terminals.` },
    );
    if (!pick) return;
    let env: EnvInfo | undefined;
    if (pick.v === "auto") env = undefined;
    else if (pick.v === "none") env = { kind: "none" };
    else if (pick.v === "pixi" || pick.v === "poetry") env = { kind: pick.v, name: pick.v };
    else if (pick.v === "conda") {
      const name = await vscode.window.showInputBox({ prompt: "Conda environment name", placeHolder: "my-env" });
      if (!name) return;
      env = { kind: "conda", name: name.trim() };
    } else {
      const dir = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: "Use This Environment", defaultUri: vscode.Uri.parse(p.uri) });
      if (!dir?.[0]) return;
      if (!fs.existsSync(path.join(dir[0].fsPath, "pyvenv.cfg"))) {
        vscode.window.showWarningMessage("That folder does not look like a Python virtual environment (it has no pyvenv.cfg).");
        return;
      }
      env = { kind: "venv", path: dir[0].fsPath, name: path.basename(dir[0].fsPath) };
    }
    await this.store.update(p.id, { envOverride: env });
  }

  private suggestions(p: DockProject): Array<{ label: string; command: string }> {
    const root = vscode.Uri.parse(p.uri);
    if (!isLocal(root)) return [];
    return suggestRunCommands(root.fsPath).filter((s) => !p.runCommands.some((r) => r.command === s.command));
  }

  async runCommand(arg?: DockProject): Promise<void> {
    if (!this.terminals.canRun()) return;
    const p = await this.projectOr(arg, "Run a command in which project?");
    if (!p) return;
    const suggestions = this.suggestions(p);
    type Item = vscode.QuickPickItem & { kind2: "saved" | "suggested" | "new"; cmd?: RunCommand; sug?: { label: string; command: string } };
    const items: Item[] = [
      ...p.runCommands.map((c): Item => ({ label: `$(play) ${c.label}`, description: c.command, kind2: "saved", cmd: c })),
      ...(suggestions.length ? [{ label: "Suggested for this project", kind: vscode.QuickPickItemKind.Separator, kind2: "suggested" } as Item] : []),
      ...suggestions.map((s): Item => ({ label: `$(lightbulb) ${s.label}`, description: s.command, kind2: "suggested", sug: s })),
      { label: "", kind: vscode.QuickPickItemKind.Separator, kind2: "new" },
      { label: "$(add) Write your own command…", kind2: "new" },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: `Run in ${p.name}`, matchOnDescription: true });
    if (!pick) return;
    if (pick.kind2 === "saved" && pick.cmd) {
      await this.terminals.runInProject(p, pick.cmd.command, pick.cmd.label, pick.cmd.cwd);
    } else if (pick.kind2 === "suggested" && pick.sug) {
      const c: RunCommand = { id: randomUUID(), label: pick.sug.label, command: pick.sug.command };
      await this.store.update(p.id, { runCommands: [...p.runCommands, c] });
      await this.terminals.runInProject(p, c.command, c.label);
    } else if (pick.kind2 === "new") {
      const c = await this.askCommand();
      if (!c) return;
      await this.store.update(p.id, { runCommands: [...p.runCommands, c] });
      await this.terminals.runInProject(p, c.command, c.label, c.cwd);
    }
  }

  private async askCommand(existing?: RunCommand): Promise<RunCommand | undefined> {
    const label = await vscode.window.showInputBox({ prompt: "Name for this command", value: existing?.label, placeHolder: "Dev server" });
    if (!label?.trim()) return undefined;
    const command = await vscode.window.showInputBox({ prompt: "The command to run", value: existing?.command, placeHolder: "npm run dev" });
    if (!command?.trim()) return undefined;
    const cwd = await vscode.window.showInputBox({ prompt: "Run in a sub-folder? (optional)", value: existing?.cwd, placeHolder: "Leave empty to run in the project folder" });
    if (cwd === undefined) return undefined;
    return { id: existing?.id ?? randomUUID(), label: label.trim(), command: command.trim(), cwd: cwd.trim() || undefined, start: existing?.start };
  }

  async manageCommands(arg?: DockProject): Promise<void> {
    const p = await this.projectOr(arg, "Manage commands for which project?");
    if (!p) return;
    const qp = vscode.window.createQuickPick<vscode.QuickPickItem & { c?: RunCommand }>();
    qp.title = `Commands · ${p.name}`;
    qp.placeholder = "Enter to edit. Use the play button to include a command in Start Project.";
    const build = (): void => {
      const cmds = this.store.byId(p.id)?.runCommands ?? [];
      qp.items = [
        { label: "$(add) Add a command…" },
        ...cmds.map((c, index) => ({
          label: `${c.start ? "$(debug-start) " : ""}${c.label}`,
          description: c.command,
          detail: c.cwd ? `in ${c.cwd}` : undefined,
          c,
          buttons: [
            { iconPath: new vscode.ThemeIcon(c.start ? "debug-stop" : "debug-start"), tooltip: c.start ? "Do not run on Start Project" : "Run on Start Project" },
            ...(index ? [{ iconPath: new vscode.ThemeIcon("arrow-up"), tooltip: "Move up" }] : []),
            ...(index < cmds.length - 1 ? [{ iconPath: new vscode.ThemeIcon("arrow-down"), tooltip: "Move down" }] : []),
            { iconPath: new vscode.ThemeIcon("edit"), tooltip: "Edit" },
            { iconPath: new vscode.ThemeIcon("trash"), tooltip: "Delete" },
          ],
        })),
      ];
    };
    build();
    const editCommand = async (existing?: RunCommand): Promise<void> => {
      qp.hide();
      const edited = await this.askCommand(existing);
      const current = this.store.byId(p.id);
      if (!current) return;
      if (edited) {
        const runCommands = existing
          ? current.runCommands.map(c => c.id === existing.id ? edited : c)
          : [...current.runCommands, edited];
        await this.store.update(p.id, { runCommands });
      }
      await this.manageCommands(current);
    };
    qp.onDidAccept(() => {
      const sel = qp.selectedItems[0];
      if (sel) void editCommand(sel.c);
    });
    qp.onDidTriggerItemButton(async ({ item, button }) => {
      const cur = this.store.byId(p.id);
      if (!cur || !item.c) return;
      const list = [...cur.runCommands];
      const i = list.findIndex(x => x.id === item.c?.id);
      if (i < 0) return;
      const tip = button.tooltip ?? "";
      if (tip === "Edit") return editCommand(list[i]);
      if (tip === "Delete") {
        qp.hide();
        if (await confirmAction(`Delete “${list[i].label}”?`, "Delete Command", list[i].command)) {
          await this.store.update(p.id, {runCommands: cur.runCommands.filter(c => c.id !== item.c?.id)});
        }
        return this.manageCommands(cur);
      }
      if (tip === "Move up" && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      else if (tip === "Move down" && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
      else if (tip.includes("Start Project")) list[i] = { ...list[i], start: !list[i].start };
      await this.store.update(p.id, { runCommands: list });
      build();
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }

  /** Runs your usual "start" commands, each in its own terminal. */
  async startProject(arg?: DockProject): Promise<void> {
    if (!this.terminals.canRun()) return;
    const p = await this.projectOr(arg, "Start which project?");
    if (!p) return;
    let starters = p.runCommands.filter((c) => c.start);
    if (starters.length === 0) {
      const options = [...p.runCommands, ...this.suggestions(p).map((s) => ({ id: randomUUID(), label: s.label, command: s.command }))];
      if (options.length === 0) {
        const pick = await vscode.window.showInformationMessage("Dock has no commands for this project yet. Add the commands you run every day, and Start Project will run them for you.", "Add a Command…");
        if (pick) await this.manageCommands(p);
        return;
      }
      const chosen = await vscode.window.showQuickPick(
        options.map((o) => ({ label: o.label, description: o.command, picked: false, o })),
        { canPickMany: true, placeHolder: "Which commands should Start Project run? Dock remembers your choice." },
      );
      if (!chosen?.length) return;
      const chosenIds = new Set(chosen.map((c) => c.o.id));
      const all = options.filter(o => chosenIds.has(o.id) || p.runCommands.some(c => c.id === o.id))
        .map(o => ({ ...o, start: chosenIds.has(o.id) }));
      await this.store.update(p.id, { runCommands: all as RunCommand[] });
      starters = all.filter((c) => c.start) as RunCommand[];
    }
    for (const c of starters) await this.terminals.runInProject(p, c.command, c.label, c.cwd);
  }

  /** Closes the terminals Dock started for the project. This stops its dev servers. */
  async stopProject(arg?: DockProject): Promise<void> {
    const p = await this.projectOr(arg, "Stop which project?");
    if (!p) return;
    const n = this.terminals.stop(p.id);
    vscode.window.showInformationMessage(n ? `Stopped ${n} terminal${n === 1 ? "" : "s"} for “${p.name}”.` : `Nothing is running that Dock started for “${p.name}”.`);
  }

  // ================================================================ links, notes

  async openOnWeb(arg?: DockProject): Promise<void> {
    const p = await this.projectOr(arg, "Open which project on the web?");
    if (!p) return;
    const uri = vscode.Uri.parse(p.uri);
    const remote = isLocal(uri) ? await gitRemoteUrl(uri.fsPath) : undefined;
    const links = remote ? webLinks(remote) : undefined;
    if (!links) {
      vscode.window.showInformationMessage(`“${p.name}” has no git remote, so there is no web page to open.`);
      return;
    }
    const items = [
      { label: "$(repo) Repository", url: links.repo },
      ...(links.pulls ? [{ label: "$(git-pull-request) Pull requests", url: links.pulls }] : []),
      ...(links.issues ? [{ label: "$(issues) Issues", url: links.issues }] : []),
      ...(links.ci ? [{ label: "$(play-circle) Builds and actions", url: links.ci }] : []),
    ];
    const pick = items.length === 1 ? items[0] : await vscode.window.showQuickPick(items.map((i) => ({ ...i, description: i.url })), { placeHolder: `Open ${p.name} on the web` });
    if (pick) await vscode.env.openExternal(vscode.Uri.parse(pick.url));
  }

  async setNote(arg?: DockProject): Promise<void> {
    const p = await this.projectOr(arg, "Add a note to which project?");
    if (!p) return;
    const v = await vscode.window.showInputBox({
      prompt: `Where did you leave off in “${p.name}”?`,
      value: p.note,
      placeHolder: "For example: fix the login bug in auth.ts",
      title: "Project note (leave empty to remove)",
    });
    if (v === undefined) return;
    await this.store.update(p.id, { note: v.trim() || undefined });
  }

  // ================================================================ checks

  /** The deep check: keys in your code and very large files. mode "quiet" is used for the automatic check. */
  async checkSecrets(arg?: DockProject, mode: "ask" | "quiet" = "ask"): Promise<void> {
    const p = await this.projectOr(arg, "Check which project?");
    if (!p) return;
    const uri = vscode.Uri.parse(p.uri);
    if (!isLocal(uri)) {
      if (mode === "ask") vscode.window.showInformationMessage("This check works on local folders. Open the remote window and run it there.");
      return;
    }
    const run = (): ReturnType<typeof runSafetyCheck> => runSafetyCheck(uri.fsPath, { largeMB: cfg().get<number>("safety.largeFileMB", 50) });
    const result = mode === "quiet" ? await run() : await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Checking ${p.name}…` }, run);
    this.safety.set(p, uri, result.findings);
    await this.attention.refreshOne(p);
    if (mode === "ask") await this.notifications.show();
  }

  /** Runs the deep check once for the project you have open. */
  async autoCheckCurrent(): Promise<void> {
    const p = this.store.current();
    if (!p || !cfg().get<boolean>("safety.autoCheck", true) || this.safety.deepFor(p.id) !== undefined) return;
    try {
      await this.checkSecrets(p, "quiet");
    } catch (e) {
      log.error("auto check", e);
    }
  }

  clearChecks(): void {
    this.safety.clear();
  }

  async speedUp(arg?: DockProject): Promise<void> {
    const p = await this.projectOr(arg, "Speed up which project?");
    if (!p) return;
    const uri = vscode.Uri.parse(p.uri);
    if (!isLocal(uri)) {
      vscode.window.showInformationMessage("This works on local folders. Open the remote window and run it there.");
      return;
    }
    const heavy = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Measuring ${p.name}…` }, () => findHeavyFolders(uri.fsPath));
    if (heavy.length === 0) {
      vscode.window.showInformationMessage(`“${p.name}” has no large folders that slow VS Code down.`);
      return;
    }
    const picked = await vscode.window.showQuickPick(
      heavy.map((h) => ({ label: `${h.rel}/`, description: `${h.capped ? "more than " : ""}${formatBytes(h.bytes)}`, detail: `${h.files.toLocaleString()}${h.capped ? "+" : ""} files`, picked: true, rel: h.rel })),
      { canPickMany: true, placeHolder: "VS Code watches and searches every file. Untick any folder you want to keep searching. Your files are not changed." },
    );
    if (!picked?.length) return;
    const wf = vscode.workspace.getWorkspaceFolder(uri);
    if (!wf) {
      const pick = await vscode.window.showInformationMessage("Add this project to your workspace first, then run this again.", "Add to Workspace");
      if (pick) await addFolderToWorkspace(uri, p.name);
      return;
    }
    const patterns = excludePatterns(picked.map((x) => x.rel));
    for (const [section, key] of [["files", "watcherExclude"], ["search", "exclude"]] as const) {
      const c = vscode.workspace.getConfiguration(section, wf.uri);
      const existing = c.inspect<Record<string, boolean>>(key)?.workspaceFolderValue ?? {};
      await c.update(key, { ...existing, ...patterns }, vscode.ConfigurationTarget.WorkspaceFolder);
    }
    vscode.window.showInformationMessage(`Done. ${picked.length} folder${picked.length === 1 ? " is" : "s are"} now skipped by file watching and search. This is saved in .vscode/settings.json.`);
  }

  // ================================================================ free up space

  /** Finds folders you can rebuild (like node_modules) in all your projects, and removes the ones you tick. */
  async freeUpSpace(): Promise<void> {
    const locals = this.store.projects.filter((p) => isLocal(vscode.Uri.parse(p.uri)) && !p.missing);
    if (locals.length === 0) {
      vscode.window.showInformationMessage("Add some projects to Dock first. Then Dock can look for folders you can remove.");
      return;
    }
    const rows: Array<{ p: DockProject; rel: string; bytes: number; files: number; capped: boolean }> = [];
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Looking for folders you can rebuild…", cancellable: true }, async (progress, token) => {
      for (const p of locals) {
        if (token.isCancellationRequested) break;
        progress.report({ message: p.name, increment: 100 / locals.length });
        for (const c of await findCleanable(vscode.Uri.parse(p.uri).fsPath)) rows.push({ p, ...c });
      }
    });
    if (rows.length === 0) {
      vscode.window.showInformationMessage("Nothing to clean up. None of your projects have big folders that can be rebuilt.");
      return;
    }
    rows.sort((a, b) => b.bytes - a.bytes);
    const days = cfg().get<number>("cleanup.daysUnused", 60);
    const currentId = this.store.current()?.id;
    const old = (p: DockProject): boolean => !p.lastOpened || Date.now() - new Date(p.lastOpened).getTime() > days * 86_400_000;
    const total = rows.reduce((n, r) => n + r.bytes, 0);
    const picked = await vscode.window.showQuickPick(
      rows.map((r) => ({
        label: `$(trash) ${r.p.name}  ›  ${r.rel}`,
        description: `${r.capped ? "more than " : ""}${formatBytes(r.bytes)}`,
        detail: r.p.lastOpened ? `Last opened ${relativeTime(r.p.lastOpened)}. You can rebuild it later with the project's own tool.` : "Never opened from Dock. You can rebuild it later with the project's own tool.",
        picked: old(r.p) && r.p.id !== currentId,
        r,
      })),
      { canPickMany: true, matchOnDescription: true, placeHolder: `You can free up to ${formatBytes(total)}. Projects not opened for ${days} days are ticked. Source files are never touched.` },
    );
    if (!picked?.length) return;
    const sum = picked.reduce((n, x) => n + x.r.bytes, 0);
    const title = `Remove ${picked.length} folder${picked.length === 1 ? "" : "s"} (${formatBytes(sum)})?`;
    const answer = await vscode.window.showQuickPick([
      { label: "Cancel" },
      { label: "Move to Trash", detail: "You can restore the folders until the Trash is emptied." },
      { label: "Delete Forever", detail: "Permanently delete the selected folders and everything inside them." },
    ], { title, placeHolder: "Choose how to remove the selected folders." });
    if (!answer || !["Move to Trash", "Delete Forever"].includes(answer.label)) return;
    const trash = answer.label === "Move to Trash";
    if (!trash && !await confirmAction(title, "Delete Forever", "This action cannot be undone.")) return;
    let done = 0;
    let freed = 0;
    const failed: string[] = [];
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Removing folders…" }, async (progress) => {
      for (const { r } of picked) {
        progress.report({ message: `${r.p.name} › ${r.rel}`, increment: 100 / picked.length });
        try {
          await vscode.workspace.fs.delete(vscode.Uri.joinPath(vscode.Uri.parse(r.p.uri), r.rel), { recursive: true, useTrash: trash });
          done++;
          freed += r.bytes;
        } catch (e) {
          log.error(`free up space: ${r.p.name}/${r.rel}`, e);
          failed.push(`${r.p.name} › ${r.rel}`);
        }
      }
    });
    await this.attention.refresh(true);
    this.tree.refresh();
    const base = `Removed ${done} folder${done === 1 ? "" : "s"} (${formatBytes(freed)}).`;
    const tail = trash && done ? " They are in the Trash. Empty the Trash to get the space back." : "";
    const fail = failed.length ? ` Could not remove: ${failed.join(", ")}.` : "";
    vscode.window.showInformationMessage(base + tail + fail);
  }

  // ================================================================ edit projects

  async setGroup(list: DockProject[]): Promise<void> {
    if (!list.length) return;
    const groups = this.store.groups();
    const pick = await vscode.window.showQuickPick(
      [...groups.map((g) => ({ label: g, v: g })), { label: "$(add) New group…", v: "__new" }, { label: "$(close) No group", v: "__none" }],
      { placeHolder: list.length === 1 ? `Group for ${list[0].name}` : `Group for ${list.length} projects` },
    );
    if (!pick) return;
    const ids = list.map((p) => p.id);
    if (pick.v === "__none") return this.store.setGroup(ids, undefined);
    if (pick.v === "__new") {
      const name = await vscode.window.showInputBox({ prompt: "Group name", placeHolder: "Work" });
      if (!name?.trim()) return;
      return this.store.setGroup(ids, name.trim());
    }
    return this.store.setGroup(ids, pick.v);
  }

  async rename(p: DockProject): Promise<void> {
    const v = await vscode.window.showInputBox({ prompt: "Name shown in Dock", value: p.name });
    if (v?.trim()) await this.store.update(p.id, { name: v.trim() });
  }

  async relink(p: DockProject): Promise<void> {
    const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: "Use This Folder", title: `Where is “${p.name}” now?` });
    if (picked?.[0]) await this.store.relink(p.id, picked[0]);
  }

  async remove(p: DockProject): Promise<void> {
    const index = this.store.indexOf(p.id);
    const snapshot = { ...p };
    await this.store.remove(p.id, !!p.auto);
    const pick = await vscode.window.showInformationMessage(`Removed “${p.name}” from Dock. Your files are not touched.`, "Undo");
    if (pick === "Undo") await this.store.insert(snapshot, index);
  }

  async copyPath(p: DockProject): Promise<void> {
    const u = vscode.Uri.parse(p.uri);
    await vscode.env.clipboard.writeText(isLocal(u) ? u.fsPath : u.toString());
    vscode.window.setStatusBarMessage("Path copied", 2000);
  }

  // ================================================================ sets

  private async pickMembers(title: string, preselected: string[]): Promise<string[] | undefined> {
    // Keep the primary folder first even when a different project was opened recently.
    const order = new Map(preselected.map((id, i) => [id, i]));
    const projects = this.recent().sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
    const picked = await vscode.window.showQuickPick(
      projects.map((p) => ({ label: p.name, description: displayPath(vscode.Uri.parse(p.uri)), picked: order.has(p.id), id: p.id })),
      { canPickMany: true, placeHolder: title, matchOnDescription: true },
    );
    if (!picked) return undefined;
    const selected = new Set(picked.map(x => x.id));
    return projects.filter(p => selected.has(p.id)).map(p => p.id);
  }

  private validateSetName(name: string, currentId?: string): string | undefined {
    const value = name.trim().toLowerCase();
    if (!value) return "Enter a set name.";
    if (this.store.sets.some(s => s.id !== currentId && s.name.toLowerCase() === value)) {
      return "A set with this name already exists. Choose another name.";
    }
    return undefined;
  }

  async createSet(preselected: DockProject[] = []): Promise<void> {
    const ids = await this.pickMembers("Choose the projects for this set (for example: web, api and infra)", preselected.map((p) => p.id));
    if (!ids?.length) return;
    const name = await vscode.window.showInputBox({
      prompt: "Name this set", placeHolder: "My product", validateInput: name => this.validateSetName(name),
    });
    if (!name?.trim()) return;
    await this.store.createSet(name, ids);
    vscode.window.setStatusBarMessage(`Created the set “${name.trim()}”`, 3000);
  }

  async editSet(set: DockSet): Promise<void> {
    const ids = await this.pickMembers(`Projects in “${set.name}”. The first one is the primary folder.`, set.projectIds);
    if (ids) await this.store.updateSet(set.id, { projectIds: ids });
  }

  async renameSet(set: DockSet): Promise<void> {
    const v = await vscode.window.showInputBox({
      prompt: "Set name", value: set.name, validateInput: name => this.validateSetName(name, set.id),
    });
    if (v?.trim()) await this.store.updateSet(set.id, { name: v.trim() });
  }

  async deleteSet(set: DockSet): Promise<void> {
    const ok = await confirmAction(`Delete the set “${set.name}”?`, "Delete Set", "The projects and their files will stay in place.");
    if (ok) await this.store.deleteSet(set.id);
  }

  async pickSet(): Promise<DockSet | undefined> {
    if (this.store.sets.length === 0) {
      const pick = await vscode.window.showInformationMessage("You have no sets yet. A set opens several projects together in one window.", "Create a Set…");
      if (pick) await this.createSet();
      return undefined;
    }
    return (await vscode.window.showQuickPick(this.store.sets.map((s) => ({ label: s.name, description: `${s.projectIds.length} projects`, s })), { placeHolder: "Open which set?" }))?.s;
  }

  async openSet(set: DockSet, mode: "thisWindow" | "newWindow"): Promise<void> {
    const members = set.projectIds.map((id) => this.store.byId(id)).filter((p): p is DockProject => !!p);
    const usable = members.filter((p) => isLocal(vscode.Uri.parse(p.uri)) && !p.missing && fs.existsSync(vscode.Uri.parse(p.uri).fsPath));
    if (usable.length === 0) {
      vscode.window.showWarningMessage(`The set “${set.name}” has no projects that can be opened.`);
      return;
    }
    const dir = vscode.Uri.joinPath(this.ctx.globalStorageUri, "sets");
    await vscode.workspace.fs.createDirectory(dir);
    const file = vscode.Uri.joinPath(dir, `${set.id}.code-workspace`);
    const content = workspaceFileContent(usable.map((p) => ({ path: vscode.Uri.parse(p.uri).fsPath, name: p.name })));
    await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(content));
    for (const p of usable) await this.store.markOpened(p.id);
    if (usable.length < members.length) vscode.window.showInformationMessage(`Opened ${usable.length} of ${members.length} projects. The others are missing or are not on this computer.`);
    await vscode.commands.executeCommand("vscode.openFolder", file, { forceNewWindow: mode === "newWindow", forceReuseWindow: mode === "thisWindow" });
  }

  // ================================================================ import / export

  async exportProjects(): Promise<void> {
    const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(path.join(os.homedir(), "dock-projects.json")), filters: { JSON: ["json"] }, saveLabel: "Export" });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(this.store.exportJson()));
    vscode.window.showInformationMessage(`Exported ${this.store.projects.length} projects.`);
  }

  async importProjects(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ["json"] }, openLabel: "Import" });
    if (!picked?.[0]) return;
    try {
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(picked[0]));
      const n = await this.store.importJson(text);
      await this.store.checkMissing();
      vscode.window.showInformationMessage(n ? `Imported ${n} project${n === 1 ? "" : "s"}. Any that are in a different place on this computer show a Relink option.` : "Nothing new to import.");
    } catch {
      vscode.window.showErrorMessage("That file is not a Dock export.");
    }
  }

  /** Used by the status bar. */
  describeCurrent(): string {
    const p = this.store.current();
    return p ? `${p.name}${p.note ? ` — ${p.note}` : ""}` : baseName(vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file("/"));
  }
}
