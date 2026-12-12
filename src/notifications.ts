import * as path from "path";
import * as vscode from "vscode";
import { AttentionService } from "./attention";
import { applyGitignoreFix, GitIssue, Severity } from "./core/gitintel";
import { buildNotes, countNotes, Note, noteDetails, severityOf } from "./core/notes";
import { DockProject } from "./core/types";
import { log } from "./log";
import { ProjectsTree } from "./projectsTree";
import { SafetyDiagnostics } from "./safetyView";
import { ProjectStore } from "./store";
import { isLocal } from "./util";

type Item = vscode.QuickPickItem & { note?: Note; reset?: boolean };

const ICON: Record<Severity, string> = { critical: "$(error)", high: "$(error)", medium: "$(warning)", info: "$(info)" };
const BTN_FIX = "Fix automatically";
const BTN_DETAILS = "View details";
const BTN_HIDE = "Dismiss";

/** The list behind the bell button. It says in plain words what is wrong, and takes you there. */
export class NotificationService {
  /** Set by the extension after everything is created. */
  relink: (p: DockProject) => Promise<void> = async () => undefined;

  constructor(
    private readonly store: ProjectStore,
    private readonly attention: AttentionService,
    private readonly safety: SafetyDiagnostics,
    private readonly tree: ProjectsTree,
  ) {}

  /** Every note for every project, without the ones you hid. */
  collect(includeHidden = false): Note[] {
    const out: Note[] = [];
    for (const p of this.store.projects) {
      const st = this.attention.stateOf(p);
      const notes = buildNotes({
        project: { id: p.id, name: p.name, missing: p.missing },
        git: st.status,
        intel: st.intel,
        deep: isLocal(vscode.Uri.parse(p.uri)) ? this.safety.deepFor(p.id) : undefined,
      });
      out.push(...notes.filter((n) => includeHidden || !this.store.isDismissed(n.id)));
    }
    const rank = { problem: 0, info: 1, ok: 2 } as const;
    const sev = { critical: 0, high: 1, medium: 2, info: 3 } as const;
    return out.sort((a, b) => rank[a.level] - rank[b.level] || sev[severityOf(a)] - sev[severityOf(b)]);
  }

  counts(): { problems: number; info: number } {
    return countNotes(this.collect());
  }

  async show(): Promise<void> {
    if (this.store.projects.length === 0) {
      vscode.window.showInformationMessage("Add a project to Dock first. Then the bell can tell you what needs a look.");
      return;
    }
    await this.attention.refresh(true);
    const qp = vscode.window.createQuickPick<Item>();
    qp.matchOnDescription = true;
    qp.matchOnDetail = true;

    const build = (): void => {
      const notes = this.collect();
      const { problems, info } = countNotes(notes);
      qp.title = problems + info === 0 ? "Dock notifications" : `Dock notifications (${problems + info})`;
      qp.placeholder = problems + info === 0 ? "Nothing needs your attention." : "Pick one to go to it. Use the buttons to fix, read about, or hide it.";
      const items: Item[] = [];
      const section = (label: string, list: Note[]): void => {
        if (!list.length) return;
        items.push({ label: `${label} (${list.length})`, kind: vscode.QuickPickItemKind.Separator });
        for (const n of list) {
          const sev = severityOf(n);
          const where = n.file ? ` · ${n.file}${n.line ? `:${n.line}` : ""}` : "";
          const buttons: vscode.QuickInputButton[] = [];
          if (n.fix) buttons.push({ iconPath: new vscode.ThemeIcon("wrench"), tooltip: n.fix === "relink" ? "Find it again" : BTN_FIX });
          if (n.issue) buttons.push({ iconPath: new vscode.ThemeIcon("info"), tooltip: BTN_DETAILS });
          if (n.level !== "ok") buttons.push({ iconPath: new vscode.ThemeIcon("close"), tooltip: BTN_HIDE });
          const icon = n.level === "ok" ? "$(pass)" : n.severity ? ICON[sev] : n.level === "problem" ? "$(error)" : "$(info)";
          items.push({ label: `${icon} ${n.title}`, description: `${n.projectName}${where}`, detail: n.detail, note: n, buttons });
        }
      };
      const problems2 = notes.filter((n) => n.level === "problem");
      section("Critical", problems2.filter((n) => severityOf(n) === "critical"));
      section("High priority", problems2.filter((n) => severityOf(n) === "high"));
      section("Medium priority", problems2.filter((n) => severityOf(n) === "medium"));
      section("Good to know", notes.filter((n) => n.level === "info"));
      section("Checked and fine", notes.filter((n) => n.level === "ok"));
      if (this.collect(true).length !== notes.length) {
        items.push({ label: "", kind: vscode.QuickPickItemKind.Separator });
        items.push({ label: "$(history) Show the notifications I hid", reset: true });
      }
      if (items.length === 0) items.push({ label: "$(pass) All your projects look good", detail: "No problems found. Dock checks again when you come back to this window." });
      qp.items = items;
    };
    build();

    qp.onDidAccept(async () => {
      const sel = qp.selectedItems[0];
      if (!sel) return;
      if (sel.reset) {
        await this.store.resetDismissed();
        build();
        return;
      }
      if (!sel.note) return;
      qp.hide();
      await this.go(sel.note);
    });
    qp.onDidTriggerItemButton(async ({ item, button }) => {
      if (!item.note) return;
      try {
        if (button.tooltip === BTN_HIDE) await this.store.dismiss(item.note.id);
        else if (button.tooltip === BTN_DETAILS) {
          qp.hide();
          await this.details(item.note);
          return;
        } else await this.fix(item.note);
      } catch (e) {
        log.error("notification button", e);
        vscode.window.showErrorMessage("Dock could not do that. Open the Dock log for details.");
      }
      build();
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }

  /** Takes you to the problem: the exact file and line, or the project in the Dock list. */
  async go(note: Note): Promise<void> {
    const p = this.store.byId(note.projectId);
    if (!p) return;
    if (note.go === "relink") return this.relink(p);
    await vscode.commands.executeCommand("dock.projects.focus");
    await this.tree.reveal(p.id);
    if (note.go !== "file" || !note.file) return;
    const uri = vscode.Uri.joinPath(vscode.Uri.parse(p.uri), note.file);
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const line = Math.max(0, Math.min((note.line ?? 1) - 1, doc.lineCount - 1));
      await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line, 0, line, 0), preview: true });
    } catch {
      vscode.window.showWarningMessage(`Cannot open ${note.file}. It may have been moved or deleted.`);
    }
  }

  /** The full explanation, with the actions that make sense for this problem. */
  async details(note: Note): Promise<void> {
    const issue = note.issue;
    const actions: string[] = [];
    if (note.fix) actions.push(BTN_FIX);
    if (issue?.untrack?.length) actions.push("Prepare Untrack in Terminal", "Copy Untrack Command");
    actions.push(BTN_HIDE);
    const pick = await vscode.window.showWarningMessage(note.title, { modal: true, detail: noteDetails(note) }, ...actions);
    if (pick === BTN_FIX) await this.fix(note);
    else if (pick === BTN_HIDE) await this.store.dismiss(note.id);
    else if (pick === "Copy Untrack Command" && issue?.untrack) {
      await vscode.env.clipboard.writeText(issue.untrack.join("\n"));
      vscode.window.setStatusBarMessage("Copied. Paste it into a terminal in the project folder.", 4000);
    } else if (pick === "Prepare Untrack in Terminal" && issue?.untrack) {
      const p = this.store.byId(note.projectId);
      if (!p) return;
      const term = vscode.window.createTerminal({ name: "Dock: untrack", cwd: vscode.Uri.parse(p.uri).fsPath });
      term.show();
      // Typed but not run: you read it, then press Enter yourself.
      term.sendText(issue.untrack.join(" && "), false);
    }
  }

  /** Does the safe fix for a note. */
  async fix(note: Note): Promise<void> {
    const p = this.store.byId(note.projectId);
    if (!p || !note.fix) return;
    if (note.fix === "relink") return this.relink(p);
    if (note.fix === "gitignore" && note.issue) await this.applyIssueFix(p, note.issue);
  }

  /** Adds the lines to .gitignore, asks git whether it worked, and says so honestly. */
  private async applyIssueFix(p: DockProject, issue: GitIssue): Promise<void> {
    const folder = vscode.Uri.parse(p.uri).fsPath;
    // The note may be old. Look again, so Dock only fixes what is still wrong.
    const fresh = await this.attention.intelFor(p);
    const current = fresh?.issues.find((i) => i.id === issue.id);
    if (!current) {
      vscode.window.setStatusBarMessage("That is already fixed.", 4000);
      return;
    }
    const out = await applyGitignoreFix(folder, current);
    if (!out.ok) {
      vscode.window.showErrorMessage(out.message);
    } else if (out.verified === false) {
      const pick = await vscode.window.showWarningMessage(out.message, "Open .gitignore");
      if (pick) await vscode.window.showTextDocument(vscode.Uri.file(out.target));
    } else {
      const pick = await vscode.window.showInformationMessage(out.message, "Open .gitignore");
      if (pick) await vscode.window.showTextDocument(vscode.Uri.file(out.target));
    }
    this.safety.forget(p.id);
    await this.attention.refreshOne(p);
  }

  /** Quick Fix from the Problems panel: fixes the Git problem for one file. */
  async fixForFile(file: vscode.Uri): Promise<void> {
    const p = this.store.projects.find((x) => {
      const u = vscode.Uri.parse(x.uri);
      if (!isLocal(u)) return false;
      const rel = path.relative(u.fsPath, file.fsPath);
      return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
    });
    if (!p) {
      vscode.window.showInformationMessage("This file is not inside a project in Dock.");
      return;
    }
    const rel = path.relative(vscode.Uri.parse(p.uri).fsPath, file.fsPath).split(path.sep).join("/");
    const fresh = await this.attention.intelFor(p);
    const issue = fresh?.issues.find((i) => i.fix && i.files.includes(rel));
    if (!issue) {
      vscode.window.setStatusBarMessage("Git does not see a problem with this file now.", 4000);
      this.safety.forget(p.id);
      return;
    }
    await this.applyIssueFix(p, issue);
  }
}
