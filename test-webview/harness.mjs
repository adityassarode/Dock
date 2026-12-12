// Test harness: serves media/ over HTTP, builds the page with the REAL pageHtml() (so the real content security
// policy applies), stubs acquireVsCodeApi, and lets a test send and read messages.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const MIME = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png" };

export async function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(path.join(root, "media")) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "access-control-allow-origin": "*" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/** Builds the same HTML the extension would build, with a fake webview that points at the test server. */
export function pageFor(origin, opts) {
  const real = Module._load;
  Module._load = function (request, ...rest) {
    if (request === "vscode") return { Uri: { joinPath: (base, ...parts) => ({ rel: path.posix.join(base.rel ?? "", ...parts), toString() { return this.rel; } }) } };
    return real.call(this, request, ...rest);
  };
  try {
    const { pageHtml } = require(path.join(root, "out", "webviewHtml.js"));
    const webview = { cspSource: origin, asWebviewUri: (u) => ({ toString: () => `${origin}/${u.rel}` }) };
    return pageHtml(webview, { rel: "" }, opts);
  } finally {
    Module._load = real;
  }
}

export const FIND_PAGE = (origin) => pageFor(origin, { title: "Find", css: ["find/find.css"], scripts: ["find/find.js"], body: '<div id="app"></div>' });

/** VS Code's theme variables, so the page looks like it will in the editor. */
export const THEME = `:root{--vscode-font-family:"Segoe UI",system-ui,sans-serif;--vscode-font-size:13px;--vscode-foreground:#ccc;--vscode-editor-background:#1e1e1e;--vscode-editorWidget-background:#252526;--vscode-widget-border:#454545;--vscode-panel-border:#454545;--vscode-button-background:#0e639c;--vscode-button-foreground:#fff;--vscode-button-secondaryBackground:#3a3d41;--vscode-button-secondaryForeground:#fff;--vscode-button-secondaryHoverBackground:#45494e;--vscode-button-hoverBackground:#1177bb;--vscode-descriptionForeground:#9d9d9d;--vscode-focusBorder:#007fd4;--vscode-badge-background:#4d4d4d;--vscode-badge-foreground:#fff;--vscode-dropdown-background:#3c3c3c;--vscode-dropdown-foreground:#f0f0f0;--vscode-input-background:#3c3c3c;--vscode-input-foreground:#ccc;--vscode-list-hoverBackground:#2a2d2e;--vscode-textLink-foreground:#3794ff;--vscode-errorForeground:#f48771;--vscode-editorWarning-foreground:#cca700;--vscode-editorWidget-background:#252526;--vscode-toolbar-hoverBackground:rgba(90,93,94,.31);--vscode-progressBar-background:#0e70c0;--vscode-editorGroupHeader-tabsBackground:#252526}`;

export async function open(browser, origin, html, { width = 1100, height = 760 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.addInitScript(() => {
    window.__posted = [];
    window.__state = undefined;
    window.acquireVsCodeApi = () => ({ postMessage: (m) => window.__posted.push(JSON.parse(JSON.stringify(m))), setState: (s) => { window.__state = s; }, getState: () => window.__state });
  });
  // The page is served from the same origin as media/ so the CSP's cspSource matches.
  await page.route(origin + "/__page.html", (route) => route.fulfill({ contentType: "text/html", body: html.replace("</head>", `<style>${THEME}</style></head>`) }));
  await page.goto(origin + "/__page.html");
  return { page, ctx, errors };
}
export const send = (page, msg) => page.evaluate((m) => window.dispatchEvent(new MessageEvent("message", { data: m })), msg);
export const posted = (page, type) => page.evaluate((t) => window.__posted.filter((m) => !t || m.t === t), type);
export const clearPosted = (page) => page.evaluate(() => { window.__posted.length = 0; });
