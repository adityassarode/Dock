import * as vscode from "vscode";
import { AttentionService } from "./attention";
import { log } from "./log";
import { ProjectStore } from "./store";

/**
 * The Refresh button. It re-reads every project (moved or deleted folders, project type, Git state, sensitive files)
 * and says what happened. Clicking again while it runs does not start a second scan.
 */
export class RefreshController {
  private inflight: Promise<void> | undefined;

  constructor(
    private readonly store: ProjectStore,
    private readonly attention: AttentionService,
    private readonly redraw: () => void,
  ) {}

  get running(): boolean {
    return this.inflight !== undefined;
  }

  run(): Promise<void> {
    if (this.inflight) {
      vscode.window.setStatusBarMessage("Dock is already refreshing…", 2500);
      return this.inflight;
    }
    const job = this.work().finally(() => {
      this.inflight = undefined;
    });
    this.inflight = job;
    return job;
  }

  private async work(): Promise<void> {
    const total = this.store.projects.length + this.store.files.length;
    try {
      const summary = await vscode.window.withProgress({ location: { viewId: "dock.projects" }, title: "Refreshing Dock" }, async () => {
        await this.store.checkMissing();
        await this.store.refreshAll();
        return this.attention.refresh(true, true);
      });
      this.redraw();
      const missing = this.store.projects.filter((p) => p.missing).length;
      if (summary.failed.length) {
        const first = summary.failed[0];
        const more = summary.failed.length > 1 ? ` and ${summary.failed.length - 1} more` : "";
        const pick = await vscode.window.showWarningMessage(`Dock refreshed, but could not check ${first.name}${more}: ${first.message}`, "Show Log");
        if (pick) log.show();
      } else {
        const bits = [`${summary.checked} project${summary.checked === 1 ? "" : "s"} checked`];
        if (missing) bits.push(`${missing} not found`);
        vscode.window.setStatusBarMessage(`Dock refreshed · ${total === 0 ? "nothing to check yet" : bits.join(" · ")}`, 4000);
      }
    } catch (e) {
      log.error("refresh", e);
      const pick = await vscode.window.showErrorMessage("Dock could not finish refreshing. Your projects are unchanged.", "Show Log");
      if (pick) log.show();
      this.redraw();
    }
  }
}
