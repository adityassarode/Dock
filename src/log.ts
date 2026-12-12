import * as os from "os";
import * as vscode from "vscode";

let channel: vscode.OutputChannel | undefined;
const recent: string[] = [];

function line(level: string, text: string): void {
  const entry = `[${new Date().toISOString()}] ${level} ${text}`;
  recent.push(entry);
  if (recent.length > 80) recent.shift();
  channel?.appendLine(entry);
}

export const log = {
  init(): vscode.OutputChannel {
    channel = vscode.window.createOutputChannel("Dock");
    return channel;
  },
  info(text: string): void {
    line("INFO ", text);
  },
  error(where: string, err: unknown): void {
    const e = err as { stack?: string; message?: string };
    line("ERROR", `${where}: ${e?.stack ?? e?.message ?? String(err)}`);
  },
  show(): void {
    channel?.show(true);
  },
  /** Plain text that a person can paste into a bug report. */
  report(ctx: vscode.ExtensionContext): string {
    const v = (ctx.extension.packageJSON as { version?: string }).version ?? "?";
    return [
      `Dock ${v}`,
      `VS Code ${vscode.version}`,
      `${os.type()} ${os.release()} (${os.arch()})`,
      `Remote: ${vscode.env.remoteName ?? "none"}`,
      "",
      "Recent log:",
      ...recent.slice(-30),
    ].join("\n");
  },
};
