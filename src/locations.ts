import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { checkLocation, defaultWorkspaceLocation, resolveLocations, ResolvedLocation } from "./core/workspace";
import { log } from "./log";
import { cfg } from "./util";

const tilde = (p: string): string => {
  const home = os.homedir();
  return p === home ? "~" : p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p;
};

/**
 * Where Dock keeps new files and folders that are not inside a project.
 * The default is Documents/Dock. It is a recommendation until the person confirms it once.
 */
export class DockLocations {
  list(): ResolvedLocation[] {
    return resolveLocations({ defaultLocation: cfg().get<string>("storage.defaultLocation", ""), additional: cfg().get<string[]>("storage.additionalLocations", []) });
  }

  get default(): ResolvedLocation {
    return this.list()[0];
  }

  /** Shown in menus and prompts. */
  label(l: ResolvedLocation): string {
    return tilde(l.path);
  }

  private async saveDefault(p: string): Promise<void> {
    await cfg().update("storage.defaultLocation", p, vscode.ConfigurationTarget.Global);
  }

  private async saveAdditional(list: string[]): Promise<void> {
    await cfg().update("storage.additionalLocations", list, vscode.ConfigurationTarget.Global);
  }

  /** Makes sure the folder exists. Returns an error text, or undefined when it is ready. */
  async ensureFolder(p: string): Promise<string | undefined> {
    try {
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(p));
      return undefined;
    } catch (e) {
      log.error("create location", e);
      const code = (e as { code?: string }).code;
      return code === "NoPermissions" || code === "EACCES" ? `Dock is not allowed to create ${tilde(p)}. Pick a folder you can write to.` : `Dock could not create ${tilde(p)}: ${(e as Error).message}`;
    }
  }

  /**
   * The folder for a new file or folder that is not inside a project.
   * The first time, it explains what this folder is for and asks the person to confirm or change it.
   * Returns undefined when the person cancels.
   */
  async resolveDefaultForUse(): Promise<ResolvedLocation | undefined> {
    for (;;) {
      const def = this.default;
      if (!def.isRecommended) {
        const err = await this.ensureFolder(def.path);
        if (!err) return def;
        const pick = await vscode.window.showQuickPick(["Cancel", "Choose Another Folder…"], { title: "Cannot use this location", placeHolder: err });
        if (pick !== "Choose Another Folder…") return undefined;
        if (!(await this.chooseDefault())) return undefined;
        continue;
      }
      const choice = await vscode.window.showQuickPick([
        { label: "Use Documents/Dock", description: "Recommended", detail: def.path },
        { label: "Choose Another Folder…", detail: "You can change this later in Manage Workspace Locations." },
      ], { title: "Default location for new files and folders", placeHolder: "Used when you create an item outside a project." });
      if (choice?.label === "Use Documents/Dock") {
        const err = await this.ensureFolder(def.path);
        if (err) {
          vscode.window.showErrorMessage(err);
          continue;
        }
        await this.saveDefault(def.path);
        return this.default;
      }
      if (choice?.label === "Choose Another Folder…") {
        if (!(await this.chooseDefault())) continue;
        continue;
      }
      return undefined;
    }
  }

  /** Lets the person pick a folder and makes it the default. */
  async chooseDefault(): Promise<boolean> {
    const picked = await this.browse("Use as the Dock workspace location", this.default.path);
    if (!picked) return false;
    const check = checkLocation(picked);
    if (!check.ok) {
      vscode.window.showWarningMessage(check.reason);
      return false;
    }
    const err = await this.ensureFolder(check.path);
    if (err) {
      vscode.window.showErrorMessage(err);
      return false;
    }
    await this.saveDefault(check.path);
    return true;
  }

  private async browse(openLabel: string, start?: string): Promise<string | undefined> {
    const uris = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel, defaultUri: start ? vscode.Uri.file(start) : undefined });
    return uris?.[0]?.fsPath;
  }

  /** The manager: see every location, add one, remove one, change the default. */
  async manage(): Promise<void> {
    type Item = vscode.QuickPickItem & { act?: "add" | "change" | "recommended"; loc?: ResolvedLocation };
    const qp = vscode.window.createQuickPick<Item>();
    qp.title = "Dock workspace locations";
    qp.placeholder = "New files and folders that are not inside a project go to the default location.";
    const build = (): void => {
      const list = this.list();
      const items: Item[] = [{ label: "Locations", kind: vscode.QuickPickItemKind.Separator }];
      for (const l of list) {
        const buttons: vscode.QuickInputButton[] = [{ iconPath: new vscode.ThemeIcon("folder-opened"), tooltip: "Show in file explorer" }];
        if (!l.isDefault) buttons.push({ iconPath: new vscode.ThemeIcon("star"), tooltip: "Make this the default" }, { iconPath: new vscode.ThemeIcon("trash"), tooltip: "Remove from the list. Your files are not deleted." });
        items.push({
          label: `${l.isDefault ? "$(star-full)" : "$(folder)"} ${this.label(l)}`,
          description: l.isDefault ? (l.isRecommended ? "Default (recommended, not confirmed yet)" : "Default") : "",
          detail: l.isDefault ? "New files and folders go here when no project is selected." : "Offered when you create a new file or folder.",
          buttons,
          loc: l,
        });
      }
      items.push({ label: "", kind: vscode.QuickPickItemKind.Separator });
      items.push({ label: "$(add) Add a location…", act: "add" }, { label: "$(edit) Change the default location…", act: "change" });
      if (this.default.path !== defaultWorkspaceLocation()) items.push({ label: `$(sync) Go back to the recommended ${tilde(defaultWorkspaceLocation())}`, act: "recommended" });
      qp.items = items;
    };
    build();
    qp.onDidTriggerItemButton(async ({ item, button }) => {
      const l = item.loc;
      if (!l) return;
      if (button.tooltip === "Show in file explorer") {
        const err = await this.ensureFolder(l.path);
        if (!err) await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(l.path));
        else vscode.window.showWarningMessage(err);
      } else if (button.tooltip === "Make this the default") {
        const rest = this.list().filter((x) => x.path !== l.path && !x.isDefault).map((x) => x.path);
        const oldDefault = this.default;
        await this.saveDefault(l.path);
        await this.saveAdditional(oldDefault.isRecommended ? rest : [oldDefault.path, ...rest]);
      } else if (button.tooltip?.startsWith("Remove")) {
        await this.saveAdditional(this.list().filter((x) => !x.isDefault && x.path !== l.path).map((x) => x.path));
      }
      build();
    });
    qp.onDidAccept(async () => {
      const selected = qp.selectedItems[0];
      if (!selected) return;
      const {act, loc} = selected;
      qp.hide();
      if (loc) {
        const error = await this.ensureFolder(loc.path);
        if (error) void vscode.window.showWarningMessage(error);
        else await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(loc.path));
        return;
      }
      if (!act) return;
      if (act === "add") {
        const picked = await this.browse("Add this location");
        const check = picked ? checkLocation(picked) : undefined;
        if (check && !check.ok) vscode.window.showWarningMessage(check.reason);
        if (check?.ok) {
          const known = this.list().some((x) => x.path === check.path);
          if (!known) await this.saveAdditional([...this.list().filter((x) => !x.isDefault).map((x) => x.path), check.path]);
        }
      } else if (act === "change") {
        const old = this.default;
        if (await this.chooseDefault()) {
          const keep = old.isRecommended || old.path === this.default.path ? [] : [old.path];
          await this.saveAdditional([...keep, ...this.list().filter((x) => !x.isDefault).map((x) => x.path)]);
        }
      } else {
        await this.saveDefault(defaultWorkspaceLocation());
      }
      await this.manage();
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }
}
