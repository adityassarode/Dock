import { Overview } from "./overview";
import { Runtime } from "./runtime";
import { WorkContext } from "./workContext";
import * as vscode from "vscode";
import { AttentionService } from "./attention";
import { DockFile, DockProject } from "./core/types";
import { copyPath, openFile, renameItem, targets, trashItems } from "./fileOps";
import { FindProjects } from "./findProjects";
import { DockLocations } from "./locations";
import { NewItems } from "./newItem";
import { RefreshController } from "./refresh";
import { createIconProvider } from "./icons";
import { log } from "./log";
import { NotificationService } from "./notifications";
import { PersonalList } from "./personal";
import { Ops } from "./ops";
import { Node, ProjectDecorations, ProjectsTree, SetNode } from "./projectsTree";
import { SafetyDiagnostics } from "./safetyView";
import { ProjectStore } from "./store";
import { TerminalService } from "./terminals";
import { cfg, isDirectory, toUri } from "./util";
import { addFolderToWorkspace, makePrimary, moveFolderBy, removeWorkspaceFolders, WorkspaceTree, WsNode } from "./workspaceTree";

const TOUR_ID = "adityassarode.dock#dock.start";
const ISSUES_URL = "https://github.com/adityassarode/Dock/issues/new";

export function activate(ctx: vscode.ExtensionContext): void {
  ctx.subscriptions.push(log.init());
  log.info(`Dock ${(ctx.extension.packageJSON as { version?: string }).version} starting on VS Code ${vscode.version}`);

  const store = new ProjectStore(ctx);
  const terminals = new TerminalService(store);
  const attention = new AttentionService(store);
  const safety = new SafetyDiagnostics();
  const tree = new ProjectsTree(store, attention, createIconProvider(ctx));
  const wsTree = new WorkspaceTree();
  const notifications = new NotificationService(ctx, store, attention, safety, tree);
  const ops = new Ops(ctx, store, terminals, tree, attention, safety, notifications);
  notifications.recheck = (p) => ops.checkSecrets(p, "quiet");
  notifications.relink = (p) => ops.relink(p);
  const locations = new DockLocations();
  const newItems = new NewItems(store, tree, locations);
  const findProjects = new FindProjects(ctx, store, locations, () => {
    refreshAll();
    void attention.refresh(false);
  });
  ops.openFindProjects = () => findProjects.open();
  const decorations = new ProjectDecorations(store, attention);

  // ---------- views ----------
  const projectsView = vscode.window.createTreeView<Node>("dock.projects", {
    treeDataProvider: tree,
    dragAndDropController: tree,
    canSelectMany: true,
  });
  tree.view = projectsView;
  ctx.subscriptions.push(
    projectsView.onDidExpandElement(({ element }) => tree.setExpanded(element, true)),
    projectsView.onDidCollapseElement(({ element }) => tree.setExpanded(element, false)),
  );
  const wsView = vscode.window.createTreeView("dock.workspace", {
    treeDataProvider: wsTree,
    dragAndDropController: wsTree,
    canSelectMany: true,
  });

  /** The bell turns into a bell with a dot, and the Dock icon shows a number, when there is something to read. */
  function updateBell(): void {
    const { problems, info } = notifications.counts();
    const n = problems + info;
    void vscode.commands.executeCommand("setContext", "dock.hasNotifications", n > 0);
    const count = store.projects.length;
    projectsView.description = count ? String(count) : undefined;
    projectsView.badge = n ? { value: n, tooltip: `${n} thing${n === 1 ? "" : "s"} to look at. Click the bell.` } : undefined;
  }

  const refreshAll = (): void => {
    tree.refresh();
    decorations.refresh();
    updateBell();
    updateStatus();
  };

  // ---------- status bar ----------
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  function updateStatus(): void {
    if (!cfg().get<boolean>("showStatusBar", true) || !vscode.workspace.workspaceFolders?.length) {
      status.hide();
      return;
    }
    const cur = store.current();
    if (cur) {
      status.text = `$(root-folder) ${cur.name}`;
      status.tooltip = cur.note ? `Switch project\nNote: ${cur.note}` : "Switch project";
      status.command = "dock.quickSwitch";
    } else {
      status.text = "$(add) Add to Dock";
      status.tooltip = "Add this folder to Dock";
      status.command = "dock.addCurrent";
    }
    status.show();
  }

  ctx.subscriptions.push(
    projectsView,
    wsView,
    status,
    attention,
    terminals,
    safety,
    vscode.window.registerFileDecorationProvider(decorations),
    vscode.languages.registerCodeActionsProvider({ scheme: "file" }, safety, { providedCodeActionKinds: SafetyDiagnostics.kinds }),
    store.onDidChange(refreshAll),
    attention.onDidChange(refreshAll),
    safety.onDidChange(refreshAll),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      wsTree.refresh();
      refreshAll();
    }),
    vscode.workspace.onDidCreateFiles(() => tree.refresh()),
    vscode.workspace.onDidDeleteFiles(() => tree.refresh()),
    vscode.workspace.onDidRenameFiles(() => tree.refresh()),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("dock") && refreshAll()),
  );

  // ---------- helpers ----------
  /** Registers a command. If it fails, the person sees a clear message and the details go to the Dock log. */
  const reg = (id: string, fn: (...args: any[]) => unknown): void => {
    ctx.subscriptions.push(
      vscode.commands.registerCommand(id, async (...args: unknown[]) => {
        try {
          return await fn(...args);
        } catch (e) {
          log.error(id, e);
          const pick = await vscode.window.showErrorMessage("Something went wrong in Dock. The Dock log has the details.", "Open Log", "Report a Problem");
          if (pick === "Open Log") log.show();
          if (pick === "Report a Problem") await vscode.commands.executeCommand("dock.reportProblem");
          return undefined;
        }
      }),
    );
  };

  /** The projects a command should work on: the selection, or the clicked project. */
  const projectsOf = (arg?: unknown, all?: unknown): DockProject[] => {
    const fromNodes = (nodes: unknown[]): DockProject[] => nodes.filter((n): n is { kind: "project"; project: DockProject } => (n as { kind?: string })?.kind === "project").map((n) => n.project);
    if (Array.isArray(all) && all.length) {
      const list = fromNodes(all);
      if (list.length) return list;
    }
    const one = fromNodes([arg]);
    if (one.length) return one;
    return tree.selectedProjects();
  };
  const projectOf = (arg?: unknown): DockProject | undefined => projectsOf(arg)[0];
  const dockFileOf = (arg?: unknown): DockFile | undefined => (arg as { file?: DockFile } | undefined)?.file ?? tree.selectedDockFiles()[0];

  const work = new WorkContext(store, attention, ctx);
  const runtime = new Runtime(ctx, store, terminals);
  const overview = new Overview(ctx, store, ops, work, runtime, terminals, attention);
  const withProject = async (arg: unknown, action: (p: DockProject) => Promise<void>) => {
    const active = vscode.window.activeTextEditor?.document.uri;
    const clicked = (arg as {project?: DockProject} | undefined)?.project;
    const p = clicked ? store.byId(clicked.id) : (active && store.containing(active)) || store.current() || await ops.pickProject();
    if (p) await action(p);
  };
  reg("dock.overview", () => overview.open());
  reg("dock.pause", n => withProject(n, p => work.pause(p)));
  reg("dock.resume", n => withProject(n, p => work.resume(p)));
  reg("dock.changesSincePause", n => withProject(n, p => work.changes(p)));
  reg("dock.handoff", n => withProject(n, p => work.handoff(p)));
  reg("dock.ports", async () => { overview.open("services"); await runtime.inspect(false); });
  reg("dock.agents", () => overview.open("agents"));
  reg("dock.evaluations", () => overview.open("evaluations"));

  // ---------- personal lists ----------
  const apiKeys = new PersonalList(ctx, "dock.apiKeys");
  reg("dock.apiKeys.add", () => apiKeys.edit());
  reg("dock.apiKeys.paste", () => apiKeys.paste());
  reg("dock.apiKeys.copyAll", () => apiKeys.copyAll());
  reg("dock.apiKeys.chooseToCopy", () => apiKeys.chooseToCopy());
  reg("dock.apiKeys.copy", (name?: string) => apiKeys.copy(name));
  reg("dock.apiKeys.edit", (name: string) => apiKeys.edit(name));
  reg("dock.apiKeys.delete", (name: string) => apiKeys.remove(name));
  const requirements = new PersonalList(ctx, "dock.requirements");
  reg("dock.requirements.add", () => requirements.edit());
  reg("dock.requirements.paste", () => requirements.paste());
  reg("dock.requirements.copyAll", () => requirements.copyAll());
  reg("dock.requirements.chooseToCopy", () => requirements.chooseToCopy());
  reg("dock.requirements.copy", (name?: string) => requirements.copy(name));
  reg("dock.requirements.edit", (name: string) => requirements.edit(name));
  reg("dock.requirements.delete", (name: string) => requirements.remove(name));

  // ---------- adding ----------
  reg("dock.add", () => ops.addMenu());
  reg("dock.collapseProjects", async () => {
    await vscode.commands.executeCommand("dock.projects.focus");
    await vscode.commands.executeCommand("list.collapseAll");
  });
  reg("dock.quickSwitch", () => ops.quickSwitch());
  reg("dock.addToDock", async (arg?: unknown, all?: unknown[]) => {
    if (!arg && !all?.length) return ops.addMenu();
    // Explorer supplies URIs. Dock's project and workspace trees supply nodes.
    const list = targets(tree, arg, all);
    if (list.length) await ops.addUris(list);
  });
  reg("dock.addFolder", () => ops.addFolderDialog());
  reg("dock.addFile", () => ops.addFileDialog());
  reg("dock.addCurrent", () => ops.addCurrent());
  reg("dock.addCurrentFile", () => ops.addCurrentFile());
  reg("dock.findProjects", () => ops.findProjects());
  reg("dock.addWatchedFolder", () => ops.addWatchedFolder());
  reg("dock.importProjectManager", () => ops.importProjectManager());
  reg("dock.cloneRepo", () => ops.cloneRepo());
  reg("dock.newProject", () => ops.newProject());
  reg("dock.exportProjects", () => ops.exportProjects());
  reg("dock.importProjects", () => ops.importProjects());
  const refresh = new RefreshController(store, attention, refreshAll);
  reg("dock.refresh", () => refresh.run());
  reg("dock.tour", () => vscode.commands.executeCommand("workbench.action.openWalkthrough", TOUR_ID, false));

  // ---------- the bell ----------
  reg("dock.notifications", () => notifications.show());
  reg("dock.notifications.new", () => notifications.show());
  reg("dock.resetDismissed", () => store.resetDismissed());

  // ---------- project actions ----------
  reg("dock.open", (n?: unknown) => { const p = projectOf(n); return p && ops.open(p, "thisWindow"); });
  reg("dock.openNewWindow", (n?: unknown) => { const p = projectOf(n); return p && ops.open(p, "newWindow"); });
  reg("dock.addToWorkspace", (n?: unknown, all?: unknown) => Promise.all(projectsOf(n, all).map((p) => ops.open(p, "workspace"))));
  reg("dock.pin", (n?: unknown, all?: unknown) => store.pin(projectsOf(n, all).map((p) => p.id), true));
  reg("dock.unpin", (n?: unknown, all?: unknown) => store.pin(projectsOf(n, all).map((p) => p.id), false));
  reg("dock.setGroup", (n?: unknown, all?: unknown) => ops.setGroup(projectsOf(n, all)));
  reg("dock.rename", (n?: unknown) => { const p = projectOf(n); return p && ops.rename(p); });
  reg("dock.relink", (n?: unknown) => { const p = projectOf(n); return p && ops.relink(p); });
  reg("dock.remove", async (n?: unknown, all?: unknown) => { for (const p of projectsOf(n, all)) await ops.remove(p); });
  reg("dock.copyPath", (n?: unknown) => { const p = projectOf(n); return p && ops.copyPath(p); });
  reg("dock.reveal", (n?: unknown) => { const p = projectOf(n); return p && vscode.commands.executeCommand("revealFileInOS", vscode.Uri.parse(p.uri)); });
  reg("dock.setNote", (n?: unknown) => ops.setNote(projectOf(n)));
  reg("dock.terminalHere", async (arg?: unknown) => ops.terminalHere(toUri(arg) ?? toUri(projectsView.selection[0])));
  reg("dock.startProject", (n?: unknown) => ops.startProject(projectOf(n)));
  reg("dock.stopProject", (n?: unknown) => ops.stopProject(projectOf(n)));
  reg("dock.runCommand", (n?: unknown) => ops.runCommand(projectOf(n)));
  reg("dock.manageCommands", (n?: unknown) => ops.manageCommands(projectOf(n)));
  reg("dock.setEnvironment", (n?: unknown) => ops.setEnvironment(projectOf(n)));
  reg("dock.openOnWeb", (n?: unknown) => ops.openOnWeb(projectOf(n)));
  reg("dock.checkSecrets", (n?: unknown) => ops.checkSecrets(projectOf(n)));
  reg("dock.clearChecks", () => ops.clearChecks());
  reg("dock.speedUp", (n?: unknown) => ops.speedUp(projectOf(n)));
  reg("dock.freeUpSpace", () => ops.freeUpSpace());
  reg("dock.fixGitignore", async (fileUri: vscode.Uri) => {
    await notifications.fixForFile(fileUri);
  });

  // ---------- single files in Dock ----------
  reg("dock.file.open", (n?: unknown) => { const f = dockFileOf(n); return f && ops.openDockFile(f); });
  reg("dock.file.openToSide", (n?: unknown) => { const f = dockFileOf(n); return f && ops.openDockFile(f, true); });
  reg("dock.file.reveal", (n?: unknown) => { const f = dockFileOf(n); return f && vscode.commands.executeCommand("revealFileInOS", vscode.Uri.parse(f.uri)); });
  reg("dock.file.copyPath", async (n?: unknown) => {
    const f = dockFileOf(n);
    if (f) await vscode.env.clipboard.writeText(vscode.Uri.parse(f.uri).fsPath);
  });
  reg("dock.file.remove", (n?: unknown) => { const f = dockFileOf(n); return f && ops.removeDockFile(f); });
  /** The files the person acted on: all selected ones when several are selected, otherwise the one clicked. */
  const dockFilesOf = (n?: unknown, all?: unknown): DockFile[] => {
    const picked = (Array.isArray(all) && all.length ? all : [n]) as Array<{ file?: DockFile } | undefined>;
    const files = picked.map((x) => x?.file).filter((f): f is DockFile => !!f);
    return files.length ? files : tree.selectedDockFiles();
  };
  reg("dock.file.pin", (n?: unknown, all?: unknown) => store.pinFiles(dockFilesOf(n, all).map((f) => f.id), true));
  reg("dock.file.unpin", (n?: unknown, all?: unknown) => store.pinFiles(dockFilesOf(n, all).map((f) => f.id), false));

  // ---------- sets ----------
  const setOf = (n?: unknown): SetNode["set"] | undefined => (n as SetNode | undefined)?.set;
  reg("dock.startSet", async (n?: unknown) => {
    const clicked = setOf(n);
    const set = clicked ? store.setById(clicked.id) : await ops.pickSet();
    if (set) await runtime.startSet(set);
  });
  reg("dock.createSet", (n?: unknown, all?: unknown) => ops.createSet(projectsOf(n, all)));
  reg("dock.openSet", async () => { const s = await ops.pickSet(); if (s) await ops.openSet(s, "newWindow"); });
  reg("dock.set.open", (n?: unknown) => { const s = setOf(n); return s && ops.openSet(s, "newWindow"); });
  reg("dock.set.openHere", (n?: unknown) => { const s = setOf(n); return s && ops.openSet(s, "thisWindow"); });
  reg("dock.set.edit", (n?: unknown) => { const s = setOf(n); return s && ops.editSet(s); });
  reg("dock.set.rename", (n?: unknown) => { const s = setOf(n); return s && ops.renameSet(s); });
  reg("dock.set.delete", (n?: unknown) => { const s = setOf(n); return s && ops.deleteSet(s); });

  // ---------- workspace view ----------
  reg("dock.workspace.addFolder", () => vscode.commands.executeCommand("workbench.action.addRootFolder"));
  reg("dock.workspace.makePrimary", (n: WsNode) => n && makePrimary(n.folder.uri));
  reg("dock.workspace.moveUp", (n: WsNode) => n && moveFolderBy(n.folder.uri, -1));
  reg("dock.workspace.moveDown", (n: WsNode) => n && moveFolderBy(n.folder.uri, 1));
  reg("dock.workspace.remove", (n: WsNode, all?: WsNode[]) => {
    const list = all?.length ? all : n ? [n] : [];
    if (list.length && !removeWorkspaceFolders(list.map(x => x.folder.uri))) {
      void vscode.window.showWarningMessage("VS Code could not update the workspace. Check Open Folders and try again.");
    }
  });
  reg("dock.workspace.reveal", (n: WsNode) => n && vscode.commands.executeCommand("revealInExplorer", n.folder.uri));

  // ---------- files inside projects ----------
  reg("dock.files.open", (arg: unknown) => openFile(arg, true));
  reg("dock.files.openToSide", async (arg: unknown) => {
    const u = toUri(arg);
    if (u) await vscode.commands.executeCommand("vscode.open", u, { viewColumn: vscode.ViewColumn.Beside });
  });
  reg("dock.files.newFile", (arg: unknown) => newItems.create("file", arg));
  reg("dock.files.newFolder", (arg: unknown) => newItems.create("folder", arg));
  reg("dock.locations", () => locations.manage());
  reg("dock.files.rename", (arg: unknown) => renameItem(tree, arg));
  reg("dock.files.trash", (arg: unknown, all?: unknown) => trashItems(tree, arg, all));
  reg("dock.files.copyPath", (arg: unknown) => copyPath(tree, arg, false));
  reg("dock.files.copyRelativePath", (arg: unknown) => copyPath(tree, arg, true));
  reg("dock.files.reveal", (arg: unknown, all?: unknown) => {
    const u = targets(tree, arg, all)[0];
    return u ? vscode.commands.executeCommand("revealFileInOS", u) : undefined;
  });
  reg("dock.files.addToWorkspace", async (arg: unknown) => {
    const u = toUri(arg);
    if (u && (await isDirectory(u))) await addFolderToWorkspace(u);
  });
  reg("dock.files.refresh", () => tree.refresh());

  // ---------- help ----------
  reg("dock.showLog", () => log.show());
  reg("dock.reportProblem", async () => {
    await vscode.env.clipboard.writeText(log.report(ctx));
    vscode.window.showInformationMessage("The details are copied. Paste them into the new GitHub issue.");
    await vscode.env.openExternal(vscode.Uri.parse(ISSUES_URL));
  });

  // ---------- start-up work (the tour opens once for new and existing users) ----------
  updateStatus();
  void (async () => {
    try {
      await store.checkMissing();
      const cur = store.current();
      if (cur) {
        await store.markOpened(cur.id);
        await store.refreshMeta(cur);
      }
      if (cfg().get<boolean>("autoDiscover", true)) await ops.scanWatched(true);
      attention.start();
      setTimeout(() => void ops.autoCheckCurrent(), 8000);

      if (!ctx.globalState.get<boolean>("dock.tourShown.v2")) {
        await ctx.globalState.update("dock.tourShown.v2", true);
        await vscode.commands.executeCommand("dock.tour");
      }
    } catch (e) {
      log.error("start-up", e);
    }
  })();
}

export function deactivate(): void {
  /* nothing to clean up: everything is registered on the extension context */
}
