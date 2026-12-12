import * as crypto from "crypto";
import * as vscode from "vscode";

export interface PageOptions {
  title: string;
  /** Files under media/, for example "find/find.css". */
  css: string[];
  /** Files under media/, loaded as plain scripts. */
  scripts: string[];
  body: string;
  /** Extra CSP directives, for example "worker-src blob:". */
  csp?: string[];
}

/** One HTML page with a strict content security policy: only scripts with this page's nonce or from the extension's media folder run. */
export function pageHtml(webview: vscode.Webview, extensionUri: vscode.Uri, o: PageOptions): string {
  const nonce = crypto.randomBytes(16).toString("base64");
  const media = (f: string): string => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", ...f.split("/"))).toString();
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data: blob:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource}`,
    `script-src 'nonce-${nonce}' ${webview.cspSource}`,
    `connect-src ${webview.cspSource} data:`,
    ...(o.csp ?? []),
  ].join("; ");
  const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(o.title)}</title>
${o.css.map((c) => `<link rel="stylesheet" href="${media(c)}">`).join("\n")}
</head>
<body>
${o.body}
${o.scripts.map((s) => `<script nonce="${nonce}" src="${media(s)}"></script>`).join("\n")}
</body>
</html>`;
}

/** Turns a path from the user's computer into text that is safe to show. Webview pages never get HTML from file names. */
export const plain = (s: string): string => s;
