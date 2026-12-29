import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Uri, fake, calls, makeCtx, Folder } from "./fake";

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "dock-s-"));

test("store: add, dedupe, detect, containing, current", async () => {
  const { ProjectStore } = require("../store");
  const root = tmp();
  fs.mkdirSync(path.join(root, "a", "sub"), { recursive: true });
  fs.mkdirSync(path.join(root, "b"));
  fs.writeFileSync(path.join(root, "a", "requirements.txt"), "torch\n");
  const store = new ProjectStore(makeCtx());
  const r1 = await store.add(Uri.file(path.join(root, "a")));
  assert.equal(r1.created, true);
  assert.equal(r1.project.kind, "Python");
  assert.equal(r1.project.kindSource, "requirements.txt");
  assert.equal((await store.add(Uri.file(path.join(root, "a")))).created, false);
  await store.add(Uri.file(path.join(root, "b")));
  assert.equal(store.projects.length, 2);
  assert.equal(store.containing(Uri.file(path.join(root, "a", "sub", "x.py")))?.name, "a");
  assert.equal(store.containing(Uri.file("/elsewhere/x.py")), undefined);
  fake.workspace.workspaceFolders = [{ uri: Uri.file(path.join(root, "b")), name: "b", index: 0 }];
  assert.equal(store.current()?.name, "b");
});

test("store: moveBefore, pin and group", async () => {
  const { ProjectStore } = require("../store");
  const root = tmp();
  const store = new ProjectStore(makeCtx());
  for (const n of ["a", "b", "c", "d"]) {
    fs.mkdirSync(path.join(root, n));
    await store.add(Uri.file(path.join(root, n)), { name: n });
  }
  // newest first: d, c, b, a
  assert.deepEqual(store.projects.map((p: any) => p.name), ["d", "c", "b", "a"]);
  const id = (n: string): string => store.projects.find((p: any) => p.name === n).id;
  await store.moveBefore([id("a")], id("d"));
  assert.deepEqual(store.projects.map((p: any) => p.name), ["a", "d", "c", "b"]);
  await store.moveBefore([id("a"), id("d")], undefined);
  assert.deepEqual(store.projects.map((p: any) => p.name), ["c", "b", "a", "d"]);
  await store.pin([id("b")], true);
  assert.equal(store.byId(id("b")).pinned, true);
  await store.setGroup([id("b"), id("c")], "Work");
  assert.equal(store.byId(id("b")).pinned, false);
  assert.deepEqual(store.groups(), ["Work"]);
  await store.setGroup([id("b")], undefined);
  assert.equal(store.byId(id("b")).group, undefined);
});

test("store: sets are created, updated and cleaned when projects are removed", async () => {
  const { ProjectStore } = require("../store");
  const root = tmp();
  const store = new ProjectStore(makeCtx());
  for (const n of ["web", "api"]) {
    fs.mkdirSync(path.join(root, n));
    await store.add(Uri.file(path.join(root, n)), { name: n });
  }
  const ids = store.projects.map((p: any) => p.id);
  const set = await store.createSet("  My product ", ids);
  assert.equal(set.name, "My product");
  assert.equal(store.sets.length, 1);
  await store.remove(ids[0]);
  assert.deepEqual(store.setById(set.id).projectIds, [ids[1]]);
  await store.updateSet(set.id, { name: "Renamed" });
  assert.equal(store.setById(set.id).name, "Renamed");
  await store.deleteSet(set.id);
  assert.equal(store.sets.length, 0);
});

test("store: remove, insert (undo), ignore list, export and import", async () => {
  const { ProjectStore } = require("../store");
  const root = tmp();
  fs.mkdirSync(path.join(root, "x"));
  const store = new ProjectStore(makeCtx());
  const { project } = await store.add(Uri.file(path.join(root, "x")), { auto: true });
  await store.update(project.id, { pinned: true, note: "fix login", group: "Work" });
  const json = store.exportJson();
    await store.remove(project.id, true);
  assert.equal(store.projects.length, 0);
  assert.ok(store.ignored.includes(project.uri));
  await store.insert(project, 0);
  assert.equal(store.projects.length, 1);
  assert.equal(store.ignored.length, 0);
  const other = new ProjectStore(makeCtx());
  assert.equal(await other.importJson(json), 1);
  assert.equal(other.projects[0].group, "Work");
  assert.equal(other.projects[0].pinned, true);
  assert.equal(other.projects[0].note, "fix login");
  assert.equal(await other.importJson(json), 0);
});

test("store: migrates Dock 0.1.x data", () => {
  const { ProjectStore } = require("../store");
  const store = new ProjectStore(makeCtx({ dockProjects: { projects: [{ name: "Old", path: "/tmp/old", languages: ["Python"] }] } }));
  assert.equal(store.projects.length, 1);
  assert.equal(store.projects[0].name, "Old");
  assert.equal((store.projects[0] as any).stack, undefined);
});

test("workspace: moving folders sends one minimal update", () => {
  const { moveFoldersTo, makePrimary, moveFolderBy } = require("../workspaceTree");
  const mk = (n: string, i: number): Folder => ({ uri: Uri.file("/p/" + n), name: n, index: i });
  const set = (): void => { fake.workspace.workspaceFolders = ["a", "b", "c", "d"].map(mk); calls.length = 0; };

  set();
  makePrimary(Uri.file("/p/c")); // c, a, b, d  -> range 0..2
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].start, calls[0].del, calls[0].add.map((x) => x.name)], [0, 3, ["c", "a", "b"]]);

  set();
  moveFolderBy(Uri.file("/p/b"), 1); // a, c, b, d -> range 1..2
  assert.deepEqual([calls[0].start, calls[0].del, calls[0].add.map((x) => x.name)], [1, 2, ["c", "b"]]);

  set();
  moveFoldersTo([Uri.file("/p/a").toString()], Uri.file("/p/c").toString()); // drag a down onto c => after c
  assert.deepEqual([calls[0].start, calls[0].del, calls[0].add.map((x) => x.name)], [0, 3, ["b", "c", "a"]]);

  set();
  moveFoldersTo([Uri.file("/p/d").toString()], Uri.file("/p/b").toString()); // drag d up onto b => before b
  assert.deepEqual([calls[0].start, calls[0].del, calls[0].add.map((x) => x.name)], [1, 3, ["d", "b", "c"]]);

  set();
  moveFolderBy(Uri.file("/p/a"), -1); // already first: nothing
  assert.equal(calls.length, 0);
});

test("store: single files can be added, removed, exported and imported", async () => {
  const { ProjectStore } = require("../store");
  const root = tmp();
  fs.writeFileSync(path.join(root, "notes.md"), "hi");
  const store = new ProjectStore(makeCtx());
  const f = Uri.file(path.join(root, "notes.md"));
  const added = await store.addFiles([f, f]);
  assert.equal(added.length, 1);
  assert.equal(added[0].name, "notes.md");
  assert.equal((await store.addFiles([f])).length, 0);
  const json = store.exportJson();
  const other = new ProjectStore(makeCtx());
  assert.equal(await other.importJson(json), 1);
  assert.equal(other.files[0].name, "notes.md");
  await store.markFileOpened(added[0].id);
  assert.ok(store.fileById(added[0].id).lastOpened);
  assert.ok(await store.removeFile(added[0].id));
  assert.equal(store.files.length, 0);
  assert.equal(await store.removeFile("nope"), undefined);
});

test("store: hidden notifications are remembered until reset", async () => {
  const { ProjectStore } = require("../store");
  const ctx = makeCtx();
  const store = new ProjectStore(ctx);
  await store.dismiss("p1|env|.env");
  await store.dismiss("p1|env|.env");
  assert.equal(store.isDismissed("p1|env|.env"), true);
  assert.equal(new ProjectStore(ctx).isDismissed("p1|env|.env"), true); // survives a restart
  await store.dismiss("p2|dirty");
  await store.restoreDismissed("p2|dirty");
  assert.equal(new ProjectStore(ctx).isDismissed("p2|dirty"), false);
  assert.equal(store.isDismissed("p1|env|.env"), true);
  await store.resetDismissed();
  assert.equal(store.isDismissed("p1|env|.env"), false);
});

test("store: single files can be pinned and unpinned, and the pin survives a restart, export and import", async () => {
  const { ProjectStore } = require("../store");
  const root = tmp();
  const ctx = makeCtx();
  const store = new ProjectStore(ctx);
  const files = ["a.md", "b.md", "c.md"].map((n) => { fs.writeFileSync(path.join(root, n), "x"); return Uri.file(path.join(root, n)); });
  await store.addFiles(files);
  const id = (n: string): string => store.files.find((f: any) => f.name === n).id;
  assert.ok(store.files.every((f: any) => !f.pinned), "nothing is pinned to start with");
  await store.pinFiles([id("a.md"), id("c.md"), "no-such-id"], true);
  assert.deepEqual(store.files.filter((f: any) => f.pinned).map((f: any) => f.name).sort(), ["a.md", "c.md"], "an unknown id is ignored");
  await store.pinFiles([id("a.md")], false);
  assert.equal(store.files.find((f: any) => f.name === "a.md").pinned, undefined, "no flag is left behind");
  // saved: a new store on the same storage sees the pin
  const again = new ProjectStore(ctx);
  assert.deepEqual(again.files.filter((f: any) => f.pinned).map((f: any) => f.name), ["c.md"]);
  // export keeps it in the file, so a backup keeps your pins
  assert.match(store.exportJson(), /"pinned": true/);
});

test("workspace: remove nonadjacent roots in one update and ignore drops onto the selection", () => {
  const { removeWorkspaceFolders, moveFoldersTo } = require("../workspaceTree");
  const folders = ["a", "b", "c", "d"].map((name, index) => ({ uri: Uri.file("/p/" + name), name, index }));
  fake.workspace.workspaceFolders = folders;
  calls.length = 0;
  moveFoldersTo([folders[0].uri.toString()], folders[0].uri.toString());
  assert.equal(calls.length, 0);
  assert.equal(removeWorkspaceFolders([folders[1].uri, folders[3].uri]), true);
  assert.deepEqual(calls, [{start: 1, del: 3, add: [{uri: folders[2].uri, name: "c"}]}]);
  fake.workspace.workspaceFolders = [];
});
