import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";

// Checks that package.json and the code agree. A mismatch is a button that does nothing on someone's computer.
const root = path.resolve(__dirname, "..", "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const c = pkg.contributes;

function sources(dir: string): string {
  let all = "";
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "test") all += sources(p); }
    else if (e.name.endsWith(".ts")) all += fs.readFileSync(p, "utf8");
  }
  return all;
}
const code = sources(path.join(root, "src"));
const declared: string[] = c.commands.map((x: { command: string }) => x.command);

test("manifest: command ids are unique", () => {
  assert.equal(new Set(declared).size, declared.length, declared.filter((d, i) => declared.indexOf(d) !== i).join(","));
});

test("manifest: every declared command is registered in the code", () => {
  const missing = declared.filter((id) => !new RegExp(`(reg|registerCommand)\\(\\s*["'\`]${id.replace(/\./g, "\\.")}["'\`]`).test(code));
  assert.deepEqual(missing, [], "declared in package.json but never registered");
});

test("manifest: every command the code registers is declared (so it can be found and bound)", () => {
  const registered = [...code.matchAll(/(?:reg|registerCommand)\(\s*["'`](dock\.[\w.]+)["'`]/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(registered)].filter((id) => !declared.includes(id)), []);
});

test("manifest: menus, keybindings and links only point at commands that exist", () => {
  const external = /^(workbench|vscode|editor|revealFileInOS|setContext|git|explorer)\b|^dock\.projects\.focus$/;
  const used = new Set<string>();
  for (const items of Object.values(c.menus) as Array<Array<{ command?: string }>>) for (const m of items) if (m.command) used.add(m.command);
  for (const k of c.keybindings ?? []) used.add(k.command);
  for (const w of c.viewsWelcome ?? []) for (const m of String(w.contents).matchAll(/\(command:([\w.]+)/g)) used.add(m[1]);
  for (const w of c.walkthroughs ?? []) for (const s of w.steps) for (const m of String(s.description).matchAll(/\(command:([\w.]+)/g)) used.add(m[1]);
  const unknown = [...used].filter((id) => !declared.includes(id) && !external.test(id));
  assert.deepEqual(unknown, []);
});

test("manifest: submenus referenced by menus are declared", () => {
  const ids = (c.submenus ?? []).map((s: { id: string }) => s.id);
  for (const items of Object.values(c.menus) as Array<Array<{ submenu?: string }>>) for (const m of items) if (m.submenu) assert.ok(ids.includes(m.submenu), m.submenu);
  for (const id of ids) assert.ok(Array.isArray(c.menus[id]), `${id} has a menu`);
});

test("manifest: Projects has four toolbar slots and no overflow menu", () => {
  const header = c.menus["view/title"].filter((m: { when: string }) => m.when.startsWith("view == dock.projects"));
  assert.deepEqual(header.map((m: { command?: string; submenu?: string; group: string }) => [m.command ?? m.submenu, m.group]), [
    ["dock.add", "navigation@1"],
    ["dock.notifications", "navigation@2"],
    ["dock.notifications.new", "navigation@2"],
    ["dock.quickSwitch", "navigation@3"],
    ["dock.projectActions", "navigation@4"],
  ]);
  assert.match(header[1].when, /&& !dock\.hasNotifications$/);
  assert.match(header[2].when, /&& dock\.hasNotifications$/);
  const actions = c.submenus.find((m: { id: string }) => m.id === "dock.projectActions");
  assert.equal(actions.icon, "$(settings)");
  for (const id of ["dock.refresh", "dock.collapseProjects", "dock.files.newFile", "dock.files.newFolder"]) {
    assert.equal(c.menus[actions.id].filter((m: { command: string }) => m.command === id).length, 1, id);
  }
});

test("manifest: files in Dock get a pin button in place of the X, and the X is still in the right-click menu", () => {
  const rows = c.menus["view/item/context"].filter((m: { when?: string }) => /dockFileItem/.test(m.when ?? ""));
  const inline = rows.filter((m: { group: string }) => m.group.startsWith("inline")).map((m: { command: string }) => m.command).sort();
  assert.deepEqual(inline, ["dock.file.pin", "dock.file.unpin"], "no remove button on the row any more");
  assert.ok(rows.some((m: { command: string; group: string }) => m.command === "dock.file.remove" && m.group.startsWith("3_remove")), "Remove from Dock is still in the right-click menu");
  assert.equal(c.commands.find((x: { command: string }) => x.command === "dock.file.pin").icon, "$(pin)");
  assert.equal(c.commands.find((x: { command: string }) => x.command === "dock.file.unpin").icon, "$(pinned)");
  // a pinned or an unpinned file both keep Open and Open to the Side
  const open = rows.find((m: { command: string }) => m.command === "dock.file.open");
  for (const cv of ["dockFileItem", "dockFileItem.pinned"]) assert.ok(new RegExp(open.when.match(/=~ \/(.*)\//)[1]).test(cv), `${cv} can be opened`);
  assert.ok(!new RegExp(open.when.match(/=~ \/(.*)\//)[1]).test("dockFileItem.missing"), "a missing file cannot be opened");
});

test("manifest: file creation is available on projects and folders without a blank row", () => {
  const rows = c.menus["view/item/context"];
  assert.ok(!rows.some((m: { when: string }) => m.when.includes("dockEmptySpace")));
  for (const cmd of ["dock.files.newFile", "dock.files.newFolder"]) {
    const menus = rows.filter((m: { command: string; group: string }) => m.command === cmd && !m.group.startsWith("inline"));
    for (const type of ["dockProject", "dockFolder"]) {
      assert.ok(menus.some((m: { when: string }) => m.when.includes(type)));
    }
  }
});

test("manifest: the Draw and Annotate feature is completely gone", () => {
  assert.ok(!/dock\.draw|annotat|dock\.annotate|pdf-lib|pdfjs/i.test(JSON.stringify(pkg)), "nothing about it in package.json");
  assert.ok(!fs.existsSync(path.join(root, "src", "draw")));
  assert.ok(!fs.existsSync(path.join(root, "media", "draw")));
  assert.ok(!fs.existsSync(path.join(root, "media", "vendor")));
  assert.ok(!/createWebviewPanel\("dock\.draw"|DrawController|LineNotes/.test(code));
});

test("manifest: existing New Project button and its command are untouched", () => {
  const add = c.commands.find((x: { command: string }) => x.command === "dock.add");
  assert.ok(add && add.icon === "$(add)");
  const entry = c.menus["view/title"].find((m: { command: string }) => m.command === "dock.add");
  assert.equal(entry.group, "navigation@1");
});

test("manifest: version matches the changelog and the lockfile, and nothing unused is locked", () => {
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.ok(!lock.packages["node_modules/pdf-lib"], "no leftover dependency from the removed feature");
  const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
  assert.match(changelog, new RegExp(`^## \\[?${pkg.version.replace(/\./g, "\\.")}\\]?`, "m"), "CHANGELOG has an entry for this version");
});

/** A small .vscodeignore matcher: enough for the patterns Dock uses. */
function ignored(rel: string, patterns: string[]): boolean {
  let hit = false;
  for (const raw of patterns) {
    const neg = raw.startsWith("!");
    const p = (neg ? raw.slice(1) : raw).trim();
    if (!p || p.startsWith("#")) continue;
    const re = new RegExp("^" + p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\//g, "(?:.*/)?").replace(/\/\*\*$/, "(?:/.*)?").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*") + "(?:/.*)?$");
    if (re.test(rel)) hit = !neg;
  }
  return hit;
}

test("packaging: every file the extension needs at run time is NOT excluded by .vscodeignore", () => {
  const patterns = fs.readFileSync(path.join(root, ".vscodeignore"), "utf8").split(/\r?\n/);
  const need = [
    "package.json", "README.md", "CHANGELOG.md", "LICENSE", pkg.icon, pkg.main.replace(/^\.\//, ""),
    "media/find/find.js", "media/find/find.css", "media/notifications/main.js", "media/notifications/style.css", "media/overview/style.css", "media/overview/main.js", "media/walkthrough/files.md", "media/dock.svg",
    // the folder icons of the project rows (icons.ts builds these names): without them the rows show no icon
    ...["base", "open", "work", "base-expanded", "open-expanded", "work-expanded"].flatMap((state) => ["light", "dark"].map((theme) => `media/icons/folder-${state}-${theme}.svg`)),
  ];
  for (const f of need) {
    assert.ok(fs.existsSync(path.join(root, f)) || f.startsWith("dist/"), `${f} exists (dist/ is built)`);
    assert.equal(ignored(f, patterns), false, `${f} must be packaged`);
  }
  for (const f of ["src/extension.ts", "node_modules/typescript/package.json", "test-webview/draw.test.mjs", "scripts/run-tests.mjs", "out/test/core.test.js"]) assert.equal(ignored(f, patterns), true, `${f} should NOT be packaged`);
});

test("docs: linked files exist and vsce can resolve local media over HTTPS", () => {
  // vsce rewrites relative Markdown links using the GitHub repository during packaging.
  assert.match(pkg.repository.url, /^https:\/\/github\.com\//);
  for (const file of ["README.md", "docs/guide.md"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /img\.shields\.io\/visual-studio-marketplace/);
    for (const [, image, label, url] of source.matchAll(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g)) {
      if (image) {
        assert.ok(label.trim(), `missing alt text for ${url}`);
        assert.doesNotMatch(url, /\.svg($|[?#])/i);
      }
      if (url.startsWith("https://") || url.startsWith("#")) continue;
      const target = path.resolve(root, path.dirname(file), url.split("#")[0]);
      assert.ok(target.startsWith(root + path.sep) && fs.statSync(target).isFile(), `${file}: ${url}`);
    }
    // vsce also rewrites relative HTML image paths, which let us size 2x captures.
    for (const [tag, url] of source.matchAll(/<img\b[^>]*src=["']([^"']+)["'][^>]*>/g)) {
      assert.match(tag, /alt="[^"]+"/);
      if (url.startsWith("https://")) continue;
      assert.match(url, /^[.\w/-]+\.png$/);
      const target = path.resolve(root, path.dirname(file), url);
      assert.ok(target.startsWith(root + path.sep) && fs.statSync(target).isFile(), url);
    }
  }
});

test("docs: every setting in the user guide is available in this version", () => {
  const guide = fs.readFileSync(path.join(root, "docs/guide.md"), "utf8");
  const settings = new Set(guide.match(/dock\.[\w.]+/g));
  assert.deepEqual(settings, new Set(Object.keys(c.configuration.properties)));
});

test("docs: changelog lists releases in descending semantic version order", () => {
  const notes = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
  const versions = [...notes.matchAll(/^## \[?(\d+\.\d+\.\d+)\]?/gm)].map(m => m[1]);
  assert.equal(versions[0], pkg.version);
  for (let i = 1; i < versions.length; i++) {
    assert.ok(versions[i - 1].localeCompare(versions[i], "en", { numeric: true }) > 0, versions.join(", "));
  }
});

test("manifest: personal lists offer paste, selection and Copy All without a second overflow menu", () => {
  for (const id of ["dock.apiKeys", "dock.requirements"]) {
    const header = c.menus["view/title"].filter((m: { when: string }) => m.when.startsWith("view == " + id));
    assert.ok(header.every((m: { group: string }) => m.group.startsWith("navigation@")));
    const context = c.menus["view/item/context"].filter((m: { when: string; group: string }) =>
      m.when === "view == " + id && !m.group.startsWith("inline"));
    for (const action of ["copy", "copyAll", "chooseToCopy", "paste"]) {
      assert.ok(context.some((m: { command: string }) => m.command === id + "." + action));
    }
    const binding = c.keybindings.find((k: { command: string }) => k.command === id + ".paste");
    assert.equal(binding.when, "focusedView == " + id + " && listFocus && !inputFocus");
  }
});

test("release features remain reachable from Dock menus", () => {
  const reachable = new Set(Object.entries(c.menus)
    .filter(([key]) => key !== "commandPalette")
    .flatMap(([,items]) => (items as {command?:string}[]).map(m => m.command)));
  const features = ["findProjects","overview","pause","resume","changesSincePause","handoff","startSet","ports","agents","evaluations",
    ...["apiKeys","requirements"].flatMap(group => ["add","paste","chooseToCopy","copyAll","edit","delete"].map(action => group+"."+action))];
  assert.deepEqual(features.filter(name => !reachable.has("dock." + name)), []);
});

test("Dock-owned confirmations keep the workbench theme", () => {
  assert.doesNotMatch(code, /\bmodal\s*:\s*true\b/);
});

test("every submenu is reachable and every command has an entry point", () => {
  const visited = new Set<string>();
  const submenus = new Set<string>(c.submenus.map((s: {id:string})=>s.id));
  const actions = new Set<string>();
  function visit(name:string) {
    if (visited.has(name)) return;
    visited.add(name);
    for (const m of c.menus[name]) {
      if (m.command && m.when !== "false") actions.add(m.command);
      if (m.submenu) { assert.ok(submenus.has(m.submenu)); visit(m.submenu); }
    }
  }
  for (const name of Object.keys(c.menus)) if (!submenus.has(name)) visit(name);
  for (const key of c.keybindings) actions.add(key.command);
  assert.deepEqual([...submenus].filter(name=>!visited.has(name)),[]);
  const hidden = new Set(c.menus.commandPalette.filter((m:{when:string})=>m.when==="false").map((m:{command:string})=>m.command));
  for(const id of declared) {
    if (!hidden.has(id) || actions.has(id)) continue;
    assert.ok(code.includes('command: "' + id + '"') || code.includes('executeCommand("' + id + '"'), id);
  }
});

test("the Command Palette has no duplicate actions differing only by an ellipsis", () => {
  const hidden = new Set(c.menus.commandPalette.filter((m: { when: string }) => m.when === "false")
    .map((m: { command: string }) => m.command));
  const titles = new Set<string>();
  for (const item of c.commands) {
    if (hidden.has(item.command)) continue;
    const title = (item.category ?? "") + ": " + item.title.replace(/…$/, "");
    assert.ok(!titles.has(title), title);
    titles.add(title);
  }
});
