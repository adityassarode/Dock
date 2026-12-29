import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Uri, fake, makeCtx } from "./fake";

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "dock-t-"));
const names = (nodes: any[]): string[] => nodes.map((n) => (typeof n.label === "string" ? n.label : n.uri?.path.split("/").pop()));

async function setup(projectNames: string[]) {
  const { ProjectStore } = require("../store");
  const { ProjectsTree } = require("../projectsTree");
  const root = tmp();
  const store = new ProjectStore(makeCtx());
  for (const n of projectNames) {
    fs.mkdirSync(path.join(root, n));
    await store.add(Uri.file(path.join(root, n)), { name: n });
  }
  const status = new Map<string, { dirty: boolean; ahead: number; behind: number }>();
  const attention = {
    stateOf: (p: any) => ({ branch: "main", status: status.get(p.id) }),
    needsAttention: (p: any) => !!status.get(p.id),
    describe: (p: any) => (status.get(p.id) ? "changes not saved in git" : ""),
  };
  const icons = { folder: (state: string, expanded = false) => ({ state, expanded, light: Uri.file(`/i/${state}-l.svg`), dark: Uri.file(`/i/${state}-d.svg`) }) };
  const tree = new ProjectsTree(store, attention, icons);
  return { store, tree, status, root };
}

test("tree: the first row is a usable project", async () => {
  const { tree } = await setup(["a", "b"]);
  const nodes = await tree.getChildren();
  assert.deepEqual(names(nodes), ["b", "a"]);
  assert.equal(nodes[0].command, undefined);
  assert.equal(nodes[0].collapsibleState, 1);
  assert.equal(nodes[0].contextValue, "dockProject");
});

test("tree: folder icons track expansion independently in the library and sets", async () => {
  const { store, tree } = await setup(["a", "b"]);
  await store.createSet("Both", store.projects.map((p: any) => p.id));
  const [first, , sets] = await tree.getChildren();
  const [set] = await tree.getChildren(sets);
  const copy = (await tree.getChildren(set)).find((n: any) => n.project.id === first.project.id);
  assert.equal(tree.getTreeItem(first).iconPath.expanded, false);
  tree.setExpanded(first, true);
  assert.equal(tree.getTreeItem(first).iconPath.expanded, true);
  assert.equal(tree.getTreeItem(copy).iconPath.expanded, false);
  tree.refresh();
  const [rebuilt] = await tree.getChildren();
  assert.equal(tree.getTreeItem(rebuilt).iconPath.expanded, true);
  tree.setExpanded(rebuilt, false);
  assert.equal(tree.getTreeItem(rebuilt).iconPath.expanded, false);
});

test("tree: an empty Dock shows nothing, so the welcome text appears", async () => {
  const { tree } = await setup([]);
  assert.deepEqual(await tree.getChildren(), []);
});

test("tree: click behaviour can be changed in settings", async () => {
  const { tree } = await setup(["a"]);
  fake.settings.clickBehavior = "openNewWindow";
  assert.equal((await tree.getChildren())[0].command.command, "dock.openNewWindow");
  fake.settings.clickBehavior = "openThisWindow";
  assert.equal((await tree.getChildren())[0].command.command, "dock.open");
  delete fake.settings.clickBehavior;
});

test("tree: pinned first, headings only for groups and sets you made, files at the end", async () => {
  const { store, tree } = await setup(["a", "b", "c", "d"]);
  const id = (n: string): string => store.projects.find((p: any) => p.name === n).id;
  await store.pin([id("a")], true);
  await store.setGroup([id("b")], "Work");
  await store.createSet("Product", [id("c"), id("d")]);
  const note = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dock-note-")), "dock-note.md");
  fs.writeFileSync(note, "x");
  await store.addFiles([Uri.file(note)]);
  const roots = await tree.getChildren();
  assert.deepEqual(roots.map((r: any) => r.kind), ["project", "project", "project", "group", "dockfile", "group"]);
  assert.equal(roots[0].label, "a"); // pinned first
  assert.equal(roots[0].contextValue, "dockProject.pinned");
  assert.deepEqual(names(roots.filter((r: any) => r.kind === "group")), ["Work", "Sets"]);
  const work = await tree.getChildren(roots[3]);
  assert.deepEqual(names(work), ["b"]);
  const sets = await tree.getChildren(roots[5]);
  assert.equal(sets[0].label, "Product");
  assert.equal(sets[0].description, "2 projects");
  const members = await tree.getChildren(sets[0]);
  assert.deepEqual(names(members).sort(), ["c", "d"]);
  const all = [...roots, ...work, ...members].map((n: any) => n.id);
  assert.equal(new Set(all).size, all.length); // same project in two places keeps different ids
});

test("tree: a single file added to Dock opens on click, and a missing one says so", async () => {
  const { store, tree } = await setup(["a"]);
  const real = path.join(tmp(), "todo.txt");
  fs.writeFileSync(real, "x");
  await store.addFiles([Uri.file(real), Uri.file("/definitely/not/here.txt")]);
  const nodes = (await tree.getChildren()).filter((n: any) => n.kind === "dockfile");
  assert.equal(nodes.length, 2);
  const ok = nodes.find((n: any) => n.contextValue === "dockFileItem");
  const gone = nodes.find((n: any) => n.contextValue === "dockFileItem.missing");
  assert.equal(ok.command.command, "dock.file.open");
  assert.equal(ok.description, path.basename(path.dirname(real)));
  assert.equal(gone.description, "file not found");
  assert.equal(gone.command, undefined);
});

test("tree: files appear inside the project, folders first, hidden names skipped", async () => {
  const { store, tree } = await setup(["app"]);
  fake.dirListing[Uri.parse(store.projects[0].uri).path] = [["z.txt", 1], ["src", 2], [".git", 2], ["a.txt", 1], ["node_modules", 2]];
  const node = (await tree.getChildren())[0];
  const kids = await tree.getChildren(node);
  assert.deepEqual(names(kids), ["src", "a.txt", "z.txt"]);
  assert.equal(kids[0].iconPath, fake.ThemeIcon.Folder);
  assert.equal(kids[1].iconPath, fake.ThemeIcon.File);
  assert.equal(kids[0].contextValue, "dockFolder");
  assert.equal(kids[1].command.command, "dock.files.open");
  assert.equal(kids[1].parent, node);
});

test("tree: missing projects are flagged and cannot be expanded", async () => {
  const { store, tree } = await setup(["gone"]);
  await store.update(store.projects[0].id, { missing: true });
  const n = (await tree.getChildren())[0];
  assert.equal(n.collapsibleState, 0);
  assert.equal(n.contextValue, "dockProject.missing");
  assert.equal(n.description, "folder not found");
  assert.equal(n.iconPath.id, "warning");
});

test("tree: project icons show the state with a small dot", async () => {
  const { store, tree, status } = await setup(["a", "b", "c"]);
  const id = (n: string): string => store.projects.find((p: any) => p.name === n).id;
  fake.workspace.workspaceFolders = [{ uri: Uri.parse(store.byId(id("a")).uri), name: "a", index: 0 }];
  status.set(id("c"), { dirty: true, ahead: 0, behind: 0 });
  const nodes = (await tree.getChildren()).filter((n: any) => n.kind === "project");
  const state = (name: string): string => tree.getTreeItem(nodes.find((n: any) => n.project.name === name)).iconPath.state;
  assert.equal(state("a"), "open");
  assert.equal(state("b"), "base");
  assert.equal(state("c"), "work");
  fake.workspace.workspaceFolders = [];
});

test("tree: dragging projects onto groups, other projects and empty space", async () => {
  const { store, tree } = await setup(["a", "b", "c"]);
  const id = (n: string): string => store.projects.find((p: any) => p.name === n).id;
  const { GroupNode } = require("../projectsTree");
  const item = (v: unknown): any => ({ asString: async () => JSON.stringify(v) });
  const drop = async (target: any, ids: string[]): Promise<void> =>
    tree.handleDrop(target, { get: (m: string) => (m === "application/vnd.code.tree.dock.projects" ? item(ids) : undefined) });

  await drop(new GroupNode("group:Work", "Work", []), [id("a")]);
  assert.equal(store.byId(id("a")).group, "Work");
  await drop(undefined, [id("a")]); // empty space: back to the plain list
  assert.equal(store.byId(id("a")).group, undefined);
  assert.equal(store.projects[store.projects.length - 1].id, id("a"));

  await store.pin([id("c")], true);
  const cNode = (await tree.getChildren()).find((n: any) => n.kind === "project" && n.project.id === id("c"));
  await drop(cNode, [id("b")]); // dropping next to a pinned project pins it too
  assert.equal(store.byId(id("b")).pinned, true);
  assert.ok(store.projects.findIndex((p: any) => p.id === id("b")) < store.projects.findIndex((p: any) => p.id === id("c")));
});

test("tree: dragging files moves them with one rename edit each", async () => {
  const { tree, root } = await setup(["app"]);
  const target = (await tree.getChildren())[0];
  fake.window.showQuickPick = async (rows: any[]) => rows[1];
  const item = (v: unknown): any => ({ asString: async () => JSON.stringify([v]) });
  fake.edits.length = 0;
  await tree.handleDrop(target, { get: (m: string) => (m === "application/vnd.code.tree.dock.files" ? item(Uri.file(path.join(root, "app", "x.txt")).toString()) : undefined) });
  assert.equal(fake.edits.length, 0); // already in the project folder
  await tree.handleDrop(target, { get: (m: string) => (m === "application/vnd.code.tree.dock.files" ? item(Uri.file(path.join(root, "other", "y.txt")).toString()) : undefined) });
  assert.equal(fake.edits.length, 1);
  assert.equal((fake.edits[0] as any).moves[0][1].path, path.join(root, "app", "y.txt"));
});

test("decorations: a star for pinned, a colour for work to look at, a mark for missing", async () => {
  const { ProjectDecorations } = require("../projectsTree");
  const { store, status } = await setup(["a"]);
  const p = store.projects[0];
  const attention = { needsAttention: (x: any) => !!status.get(x.id), describe: () => "changes not saved in git" };
  const d = new ProjectDecorations(store, attention);
  const uri = Uri.parse(`dock-project:///${p.id}`);
  assert.equal(d.provideFileDecoration(uri), undefined);
  await store.pin([p.id], true);
  assert.equal(d.provideFileDecoration(uri)?.badge, "★");
  assert.equal(d.provideFileDecoration(uri)?.color, undefined);
  status.set(p.id, { dirty: true, ahead: 0, behind: 0 });
  assert.ok(d.provideFileDecoration(uri)?.color);
  await store.update(p.id, { missing: true });
  assert.equal(d.provideFileDecoration(uri)?.badge, "!");
  assert.equal(d.provideFileDecoration(Uri.file("/x")), undefined);
});

test("tree: pinned files sit at the top with pinned projects, and carry the right context value", async () => {
  const { store, tree, root } = await setup(["a", "b"]);
  const mk = (n: string): any => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dock-pf-")), n); fs.writeFileSync(f, "x"); return Uri.file(f); };
  await store.addFiles([mk("zeta.md"), mk("alpha.md")]);
  const id = (n: string): string => store.files.find((f: any) => f.name === n).id;
  let kinds = (await tree.getChildren()).map((r: any) => `${r.kind}:${r.label?.label ?? r.label ?? r.file?.name}`.trim());
  assert.deepEqual((await tree.getChildren()).filter((r: any) => r.kind === "dockfile").map((r: any) => r.file.name), ["alpha.md", "zeta.md"], "unpinned files are at the end, by name");
  await store.pinFiles([id("zeta.md")], true);
  const roots = await tree.getChildren();
  const order = roots.map((r: any) => r.kind === "dockfile" ? "file:" + r.file.name : r.kind === "project" ? "project:" + r.project.name : r.kind);
  assert.deepEqual(order, ["file:zeta.md", "project:b", "project:a", "file:alpha.md"].map((x) => x), "the pinned file is at the top, before unpinned projects");
  const pinned = roots.find((r: any) => r.kind === "dockfile" && r.file.name === "zeta.md");
  const plain = roots.find((r: any) => r.kind === "dockfile" && r.file.name === "alpha.md");
  assert.equal(pinned.contextValue, "dockFileItem.pinned");
  assert.equal(plain.contextValue, "dockFileItem");
  assert.match(String(pinned.tooltip), /^Pinned\. /);
  await store.pinFiles([id("zeta.md")], false);
  assert.equal(store.files.find((f: any) => f.name === "zeta.md").pinned, undefined, "unpinning leaves no flag behind");
  assert.equal(root !== "", true);
  void kinds;
});

test("tree: resume and Git actions are available only with the required pause data", async () => {
  const { store, tree } = await setup(["site"]);
  const p = store.projects[0];
  const entry = { branch: "main", step: "Paginate", at: "a" };
  await store.savePause(p.id, entry);
  const [paused] = await tree.getChildren();
  assert.equal(paused.contextValue, "dockProject.paused");
  assert.match(paused.description, /Paused/);
  await store.savePause(p.id, { ...entry, revision: "a".repeat(40) });
  const [committed] = await tree.getChildren();
  assert.equal(committed.contextValue, "dockProject.paused.git");
});
