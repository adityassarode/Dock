import * as vscode from "vscode";
import { isAssignment, keyName, normalizeRequirement, oneLine, parsePersonalLines, PersonalEntry as Entry } from "./core/personal";

type ListId = "dock.apiKeys" | "dock.requirements";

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
    if (!this.keys) {
      // Older versions allowed several spellings of the same requirement.
      const saved = this.ctx.globalState.get<string[]>(this.id) ?? [];
      return [...new Set(saved.map(normalizeRequirement))].map(name => ({ name }));
    }
    const saved = await this.ctx.secrets.get(this.id);
    if (saved === undefined) return [];
    // Never propagate a JSON parser error containing part of a secret to the log.
    try {
      const entries: Entry[] = JSON.parse(saved);
      if (entries.every(e => keyName.test(e.name) && typeof e.value === "string" && oneLine(e.value))) return entries;
    } catch { /* use a safe error below */ }
    throw new Error("Dock could not read the saved API keys.");
  }

  async getChildren(parent?: string): Promise<string[]> {
    if (parent !== undefined) return [];
    const rows = await this.read();
    void vscode.commands.executeCommand("setContext", this.id + ".hasEntries", rows.length > 0);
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
    await this.save(entries);
  }

  private async save(entries: Entry[]): Promise<void> {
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
    const normalize = (s: string) => this.keys ? s.trim() : normalizeRequirement(s);
    const input = await vscode.window.showInputBox({
      title: action + (this.keys ? " API Key" : " Requirement"),
      prompt: this.keys ? "Environment variable name" : "Enter one package with an optional version constraint",
      placeHolder: this.keys ? "GOOGLE_API_KEY" : "fastapi==0.115.0",
      value: old,
      validateInput: raw => {
        if (!oneLine(raw)) return "Enter one non-empty line.";
        const text = normalize(raw);
        if (!this.keys && isAssignment(text)) return "Use My API Keys for environment variables.";
        if (this.keys && !keyName.test(text)) return "Use letters, numbers and underscores. Start with a letter or underscore.";
        if (old !== text && entries.some(e => e.name === text)) return "That entry is already saved.";
        return undefined;
      },
    });
    if (!input) return;
    const name = normalize(input);
    if (!this.keys) {
      if (oneLine(name) && !isAssignment(name)) await this.update(old, { name });
      return;
    }
    const value = await vscode.window.showInputBox({
      title: action + " API Key",
      prompt: old ? "Enter a new value or leave blank to keep the saved value." : "Value for " + name,
      password: true,
      validateInput: s => (old && !s) || oneLine(s) ? undefined : "Enter a non-empty, single-line value.",
    });
    if (value === undefined) return;
    const secret = value.trim() || (await this.read()).find(e => e.name === old)?.value;
    if (secret) await this.update(old, { name, value: secret });
  }

  async remove(name: string): Promise<void> {
    const answer = await vscode.window.showQuickPick(["Cancel", "Delete"], {
      title: "Delete " + name + " from Dock?",
      placeHolder: this.keys ? "The provider key will stay active." : "Your project files will stay unchanged.",
    });
    if (answer === "Delete") await this.update(name);
  }

  private count(n: number): string {
    return n + (this.keys ? " API key" : " requirement") + (n === 1 ? "" : "s");
  }

  async paste(): Promise<void> {
    const text = await vscode.env.clipboard.readText();
    const saved = new Set((await this.read()).map(e => e.name));
    const batch = parsePersonalLines(text, this.keys, saved);
    if ("error" in batch) {
      await vscode.window.showWarningMessage(batch.error + " Nothing was added.");
      return;
    }
    if (!batch.entries.length) {
      const format = this.keys ? "NAME=value" : "package or package==version";
      await vscode.window.showInformationMessage(batch.skipped
        ? "All entries are already saved. Use Edit to change them."
        : "Copy one or more lines first, one " + format + " per line.");
      return;
    }

    // Only labels cross into Quick Pick. Keep values in the extension host.
    const picked = await vscode.window.showQuickPick(batch.entries.map(e => ({ label: e.name, picked: true })), {
      title: (this.keys ? "Add API Keys" : "Add Requirements") + (batch.skipped ? " · " + batch.skipped + (batch.skipped === 1 ? " duplicate skipped" : " duplicates skipped") : ""),
      placeHolder: this.keys ? "Values hidden. Press Enter to save checked keys in SecretStorage." : "Press Enter to save checked packages in Dock.",
      canPickMany: true,
    });
    if (!picked?.length) return;

    const selected = new Set(picked.map(p => p.label));
    const current = await this.read();
    const existing = new Set(current.map(e => e.name));
    const added = batch.entries.filter(e => selected.has(e.name) && !existing.has(e.name));
    if (added.length) await this.save([...current, ...added]);
    const skipped = selected.size - added.length;
    vscode.window.setStatusBarMessage("Added " + this.count(added.length) + (skipped ? " · " + skipped + " already saved" : ""), 3000);
  }

  async chooseToCopy(): Promise<void> {
    const rows = await this.read();
    if (!rows.length) return this.writeClipboard([]);
    const selected = new Set(this.view.selection);
    const picked = await vscode.window.showQuickPick(rows.map(e => ({ label: e.name, picked: selected.has(e.name) })), {
      title: this.keys ? "Choose API Keys to Copy" : "Choose Requirements to Copy",
      placeHolder: "Check any rows or select all. Press Enter to copy in sidebar order.",
      canPickMany: true,
    });
    if (picked?.length) await this.copyNames(new Set(picked.map(p => p.label)));
  }

  async copyAll(): Promise<void> {
    await this.writeClipboard(await this.read());
  }

  async copy(clicked?: string): Promise<void> {
    const selected = this.view.selection;
    const names = new Set(typeof clicked === "string" && !selected.includes(clicked) ? [clicked] : selected);
    if (!names.size) return this.chooseToCopy();
    await this.copyNames(names);
  }

  private async copyNames(names: Set<string>): Promise<void> {
    const rows = (await this.read()).filter(e => names.has(e.name));
    if (rows.length !== names.size) {
      this.changes.fire();
      await vscode.window.showWarningMessage("Selection changed. Select the entries again to copy.");
      return;
    }
    await this.writeClipboard(rows);
  }

  private async writeClipboard(rows: Entry[]): Promise<void> {
    if (!rows.length) {
      vscode.window.setStatusBarMessage(this.keys ? "No API keys to copy." : "No requirements to copy.", 2500);
      return;
    }
    // Trim on copy too, so keys pasted in earlier versions work without re-entry.
    await vscode.env.clipboard.writeText(rows.map(e => this.keys ? e.name + "=" + e.value!.trim() : e.name).join("\n"));
    vscode.window.setStatusBarMessage("Copied " + this.count(rows.length), 2500);
  }
}
