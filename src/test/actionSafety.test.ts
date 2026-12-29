import { test } from "node:test";
import * as assert from "node:assert/strict";
import { fake, Uri } from "./fake";
import { targets, trashItems, renameItem } from "../fileOps";
import { confirmAction } from "../prompts";
import { TerminalService } from "../terminals";

test("Escape and Enter on the first row cancel file operations", async () => {
  for (const index of [-1, 0, 1]) {
    fake.window.showQuickPick = async (rows: any[]) => rows[index];
    assert.equal(await confirmAction("Remove?", "Remove", "Example"), index === 1);
  }
});

test("trash targets only child files in mixed selections, uses the Trash, and stops for unsaved edits", async () => {
  const root = Uri.file("/my-project");
  const node = { kind: "file", uri: Uri.file("/my-project/app.ts") };
  const mixed = [{ kind: "project", uri: root }, { kind: "dockfile", uri: Uri.file("/notes.md") }, node, node];
  const tree = { rootFor: () => root, refresh: () => {} } as any;
  const deleted: any[] = [];
  fake.workspace.fs.delete = async (uri: Uri, opts: any) => deleted.push([uri.path, opts.useTrash]);
  fake.workspace.textDocuments = [{ uri: node.uri, isDirty: true }];
  fake.window.showQuickPick = async (rows: any[]) => rows[1];
  await trashItems(tree, node, mixed);
  assert.deepEqual(deleted, []);
  fake.workspace.textDocuments = [];
  await trashItems(tree, node, mixed);
  assert.deepEqual(deleted, [["/my-project/app.ts", true]]);
});

test("rename rejects a path and parent directory entries", async () => {
  fake.edits.length = 0;
  for (const name of [".", "..", "../sibling", "other/name", "other\\name"]) {
    fake.window.showInputBox = async (options: any) => {
      assert.ok(options.validateInput(name));
      return name;
    };
    await renameItem({} as any, { kind: "file", uri: Uri.file("/p/a.py") });
  }
  assert.equal(fake.edits.length, 0);
});

test("no Dock terminals or commands run in a restricted workspace", async () => {
  fake.workspace.isTrusted = false;
  fake.window.onDidCloseTerminal = () => ({ dispose: () => {} });
  fake.window.createTerminal = () => assert.fail("Restricted workspace launched a terminal");
  const service = new TerminalService({} as any);
  await service.open({ cwd: fake.Uri.file("/tmp") });
  await service.runInProject({ id: "a", uri: "file:///tmp", name: "Example" } as any, "echo demo", "test");
  service.dispose();
});

test("editing a set preserves the primary folder and checks names against other sets", async () => {
  const { Ops } = require("../ops");
  const set = { id: "one", name: "Local stack", projectIds: ["b", "a"] };
  const store = {
    projects: ["c", "a", "b"].map(id => ({ id, name: id, uri: "file:///" + id })),
    sets: [set, { id: "two", name: "Services" }],
    updateSet: (_id: string, patch: object) => Object.assign(set, patch),
  };
  const ops = new Ops({}, store);
  fake.window.showQuickPick = async (rows: any[]) => {
    assert.deepEqual(rows.map(r => r.id), ["b", "a", "c"]);
    return rows.reverse();
  };
  await ops.editSet(set);
  assert.deepEqual(set.projectIds, ["b", "a", "c"]);
  fake.window.showInputBox = async (options: any) => {
    assert.ok(options.validateInput(" SERVICES "));
    assert.ok(options.validateInput(" "));
    assert.equal(options.validateInput("Local stack"), undefined);
    return "Backend";
  };
  await ops.renameSet(set);
  assert.equal(set.name, "Backend");
});

test("Add to Dock accepts selections from Explorer, Projects and Open Folders", () => {
  const folder = Uri.file("/root");
  const child = Uri.file("/root/ui");
  const file = Uri.file("/notes.md");
  const all = [{ folder: { uri: folder } }, { uri: child }, file];
  assert.deepEqual(targets({} as any, all[0], all), [folder, child, file]);
});
