import * as vscode from "vscode";

type ListId = "dock.apiKeys" | "dock.requirements";
type Entry = { name: string; value?: string };

const oneLine = (s: string): boolean => !/[\r\n\0]/.test(s) && !!s.trim();

// Only names reach the tree, the command arguments and the selection. Keep the
// complete key list (including its index) inside a single SecretStorage record.
export class PersonalList implements vscode.TreeDataProvider<string> {
  private readonly changes = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changes.event;
  private readonly view: vscode.TreeView<string>;
  private readonly keys: boolean;

  constructor(private readonly ctx: vscode.ExtensionContext, private readonly id: ListId) {
    this.keys = id === "dock.apiKeys";
    this.view = vscode.window.createTreeView(id, { treeDataProvider: this, canSelectMany: true });
    ctx.subscriptions.push(this.view, this.changes, this.view.onDidChangeSelection(({ selection }) => {
      void vscode.commands.executeCommand("setContext", id + ".hasSelection", selection.length > 0);
    }));
    if (this.keys) {
      ctx.subscriptions.push(ctx.secrets.onDidChange(e => {
        if (e.key === id) this.changes.fire();
      }));
    } else {
      ctx.subscriptions.push(vscode.window.onDidChangeWindowState(e => {
        if (e.focused) this.changes.fire();
      }));
    }
  }

  private async read(): Promise<Entry[]> {
    if (!this.keys) return (this.ctx.globalState.get<string[]>(this.id) ?? []).map(name => ({ name }));
    const saved = await this.ctx.secrets.get(this.id);
    if (saved === undefined) return [];
    // Never propagate a JSON parser error containing part of a secret to the log.
    try {
      const entries: Entry[] = JSON.parse(saved);
      if (entries.every(e => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name) && typeof e.value === "string" && oneLine(e.value))) return entries;
    } catch { /* use a safe error below */ }
    throw new Error("Dock could not read the saved API keys.");
  }

  async getChildren(parent?: string): Promise<string[]> {
    if (parent !== undefined) return [];
    const rows = await this.read();
    this.view.description = rows.length ? String(rows.length) : undefined;
    return rows.map(row => row.name);
  }

  getTreeItem(name: string): vscode.TreeItem {
    const item = new vscode.TreeItem(name);
    item.id = name;
    item.iconPath = this.keys
      ? new vscode.ThemeIcon("key", new vscode.ThemeColor("charts.yellow"))
      : new vscode.ThemeIcon("package", new vscode.ThemeColor("charts.blue"));
    if (this.keys) item.description = "••••••";
    return item;
  }

  private async update(old: string | undefined, next?: Entry): Promise<void> {
    // Re-read after the prompt so edits in another window are preserved.
    const entries = await this.read();
    const index = old === undefined ? entries.length : entries.findIndex(e => e.name === old);
    if (index < 0) {
      this.changes.fire();
      await vscode.window.showWarningMessage("This entry has changed. Select it again.");
      return;
    }
    if (next && entries.some((e, i) => e.name === next.name && i !== index)) {
      await vscode.window.showWarningMessage("That entry is already saved.");
      return;
    }
    if (next) entries[index] = next;
    else entries.splice(index, 1);
    if (this.keys) {
      if (entries.length) await this.ctx.secrets.store(this.id, JSON.stringify(entries));
      else await this.ctx.secrets.delete(this.id);
    } else {
      await this.ctx.globalState.update(this.id, entries.map(e => e.name));
      this.changes.fire();
    }
  }

  async edit(old?: string): Promise<void> {
    const entries = await this.read();
    const action = old === undefined ? "Add" : "Edit";
    const name = (await vscode.window.showInputBox({
      title: action + (this.keys ? " API Key" : " Requirement"),
      prompt: this.keys ? "Environment variable name" : "Enter one package with an optional version constraint",
      placeHolder: this.keys ? "GOOGLE_API_KEY" : "fastapi==0.115.0",
      value: old,
      validateInput: raw => {
        const text = raw.trim();
        if (!oneLine(raw)) return "Enter one non-empty line.";
        if (this.keys && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) return "Use letters, numbers and underscores. Start with a letter or underscore.";
        if (old !== text && entries.some(e => e.name === text)) return "That entry is already saved.";
        return undefined;
      },
    }))?.trim();
    if (!name) return;
    if (!this.keys) return this.update(old, { name });
    const value = await vscode.window.showInputBox({
      title: action + " API Key",
      prompt: old ? "Enter a new value or leave blank to keep the saved value." : "Value for " + name,
      password: true,
      validateInput: s => (old && !s) || oneLine(s) ? undefined : "Enter a non-empty, single-line value.",
    });
    if (value === undefined) return;
    const secret = value || (await this.read()).find(e => e.name === old)?.value;
    if (secret) await this.update(old, { name, value: secret });
  }

  async remove(name: string): Promise<void> {
    const answer = await vscode.window.showQuickPick(["Cancel", "Delete"], {
      title: "Delete " + name + " from Dock?",
      placeHolder: this.keys ? "The provider key will stay active." : "Your project files will stay unchanged.",
    });
    if (answer === "Delete") await this.update(name);
  }

  async copy(clicked?: string): Promise<void> {
    const selected = this.view.selection;
    const names = new Set(clicked && !selected.includes(clicked) ? [clicked] : selected);
    if (!names.size) {
      vscode.window.setStatusBarMessage("Select one or more entries to copy.", 3000);
      return;
    }
    const rows = (await this.read()).filter(e => names.has(e.name));
    if (rows.length !== names.size) {
      this.changes.fire();
      await vscode.window.showWarningMessage("Selection changed. Select the entries again to copy.");
      return;
    }
    await vscode.env.clipboard.writeText(rows.map(e => this.keys ? e.name + "=" + e.value : e.name).join("\n"));
    const what = this.keys ? "API key" : "requirement";
    vscode.window.setStatusBarMessage("Copied " + rows.length + " " + what + (rows.length === 1 ? "" : "s"), 2500);
  }
}
