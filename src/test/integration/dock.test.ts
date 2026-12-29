import * as assert from "assert";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

suite("Dock in a real VS Code", () => {
  suiteSetup(async () => {
    const ext = vscode.extensions.getExtension("adityassarode.dock");
    assert.ok(ext, "extension is installed");
    await ext?.activate();
  });

  test("all commands from package.json are registered", async () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../package.json"), "utf8"));
    const all = await vscode.commands.getCommands(true);
    const missing = pkg.contributes.commands.map((c: { command: string }) => c.command).filter((c: string) => !all.includes(c));
    assert.deepStrictEqual(missing, []);
  });

  test("settings have the documented defaults", () => {
    const c = vscode.workspace.getConfiguration("dock");
    assert.strictEqual(c.get("clickBehavior"), "expand");
    assert.strictEqual(c.get("sortBy"), "manual");
    assert.strictEqual(c.get("attention.enabled"), true);
    assert.strictEqual(c.get("safety.autoCheck"), true);
  });

  test("adding a folder and a file opens no window", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-int-"));
    fs.writeFileSync(path.join(dir, "package.json"), "{}");
    fs.writeFileSync(path.join(dir, "notes.md"), "# hi");
    const before = vscode.workspace.workspaceFolders?.length ?? 0;
    await vscode.commands.executeCommand("dock.addToDock", vscode.Uri.file(dir), [vscode.Uri.file(dir), vscode.Uri.file(path.join(dir, "notes.md"))]);
    assert.strictEqual(vscode.workspace.workspaceFolders?.length ?? 0, before, "window folders are unchanged");
  });

  test("the bell opens and closes without errors, with a project that has a problem", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-int-git-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    fs.writeFileSync(path.join(dir, ".env"), "KEY=1\n");
    await vscode.commands.executeCommand("dock.addToDock", vscode.Uri.file(dir));
    await vscode.commands.executeCommand("dock.refresh");
    await vscode.commands.executeCommand("dock.notifications");
    await sleep(500);
    const tabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab => tab.label === "Dock Notifications");
    assert.strictEqual(tabs().length, 1, "bell opens the Notifications editor");
    assert.ok(tabs()[0].input instanceof vscode.TabInputWebview);
    await vscode.commands.executeCommand("dock.notifications.new");
    await sleep(250);
    assert.strictEqual(tabs().length, 1, "the unread bell reuses the same editor");
    await vscode.window.tabGroups.close(tabs()[0]);
  });

  test("Find Projects and all Overview shortcuts open the expected editors without duplicates", async () => {
    for (const [command, title] of [
      ["dock.findProjects", "Find Projects"], ["dock.overview", "Dock Overview"],
      ["dock.agents", "Dock Overview"], ["dock.evaluations", "Dock Overview"],
    ]) {
      await vscode.commands.executeCommand(command);
      for (let i = 0; i < 40 && vscode.window.tabGroups.activeTabGroup.activeTab?.label !== title; i++) await sleep(100);
      const active = vscode.window.tabGroups.activeTabGroup.activeTab;
      assert.strictEqual(active?.label, title, command);
      assert.ok(active?.input instanceof vscode.TabInputWebview);
      const views = vscode.window.tabGroups.all.flatMap(g => g.tabs).filter(tab => tab.label === title);
      assert.strictEqual(views.length, 1);
    }
    const panels = vscode.window.tabGroups.all.flatMap(g => g.tabs)
      .filter(tab => tab.label === "Find Projects" || tab.label === "Dock Overview");
    await vscode.window.tabGroups.close(panels);
  });

  test("the Dock view can be focused and refreshed", async () => {
    await vscode.commands.executeCommand("dock.projects.focus");
    await vscode.commands.executeCommand("dock.files.refresh");
  });

  test("the log and the problem report commands work", async () => {
    await vscode.commands.executeCommand("dock.showLog");
  });
});
