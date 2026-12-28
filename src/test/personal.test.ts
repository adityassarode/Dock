import * as assert from "node:assert/strict";
import { test } from "node:test";
import type { InputBoxOptions } from "vscode";
import { fake, makeCtx, EventEmitter } from "./fake";
import { PersonalList } from "../personal";

function setup() {
  const ctx = makeCtx();
  const changed = new EventEmitter<{ key: string }>();
  const records = new Map<string, string>();
  ctx.subscriptions = [];
  ctx.secrets = {
    get: async (key: string) => records.get(key),
    store: async (key: string, value: string) => { records.set(key, value); changed.fire({ key }); },
    delete: async (key: string) => { records.delete(key); changed.fire({ key }); },
    onDidChange: changed.event,
  };
  const inputs: (string | undefined)[] = [];
  const prompts: InputBoxOptions[] = [];
  const clipboard: string[] = [];
  const selection: string[] = [];
  const events = new Map<string, EventEmitter<{ selection: string[] }>>();
  const contexts = new Map<string, boolean>();
  fake.commands = { executeCommand: (cmd: string, context: string, value: boolean) => {
    if (cmd === "setContext") contexts.set(context, value);
  }};
  fake.window.createTreeView = (id: string) => {
    const changes = new EventEmitter<{ selection: string[] }>();
    events.set(id, changes);
    return { selection, onDidChangeSelection: changes.event };
  };
  fake.window.onDidChangeWindowState = () => ({ dispose() {} });
  fake.window.showInputBox = (opts: InputBoxOptions) => { prompts.push(opts); return inputs.shift(); };
  fake.window.showQuickPick = () => inputs.shift();
  fake.window.setStatusBarMessage = () => {};
  fake.env.clipboard.writeText = async (text: string) => { clipboard.push(text); };
  const keys = new PersonalList(ctx, "dock.apiKeys");
  const requirements = new PersonalList(ctx, "dock.requirements");
  return { ctx, records, keys, requirements, inputs, prompts, clipboard, selection, events, contexts };
}

test("copy actions follow the selection in each personal section independently", () => {
  const { events, contexts } = setup();
  events.get("dock.apiKeys")!.fire({ selection: ["API_KEY"] });
  events.get("dock.requirements")!.fire({ selection: ["httpx", "fastapi"] });
  assert.equal(contexts.get("dock.apiKeys.hasSelection"), true);
  events.get("dock.apiKeys")!.fire({ selection: [] });
  assert.equal(contexts.get("dock.apiKeys.hasSelection"), false);
  assert.equal(contexts.get("dock.requirements.hasSelection"), true);
});

test("keys stay in SecretStorage and only names reach rows and edit prompts", async () => {
  const { ctx, keys, inputs, prompts, selection, clipboard } = setup();
  inputs.push("FIRST", "token=1", "SECOND", "token=2");
  await keys.edit();
  await keys.edit();
  const reopened = new PersonalList(ctx, "dock.apiKeys");
  assert.deepEqual(await reopened.getChildren(), ["FIRST", "SECOND"]);
  assert.equal(ctx.globalState.get("dock.apiKeys"), undefined);
  assert.equal(prompts[1].password, true);
  assert.doesNotMatch(JSON.stringify(reopened.getTreeItem("FIRST")), /token/);
  assert.ok(prompts[0].validateInput?.("3 invalid"));
  assert.ok(prompts[1].validateInput?.("foo\nBAR=2"));
  selection.push("SECOND", "FIRST");
  await reopened.copy();
  assert.deepEqual(clipboard, ["FIRST=token=1\nSECOND=token=2"]);
});

test("rename, replace, cancel and delete keys without exposing the previous value", async () => {
  const { keys, inputs, prompts, clipboard, records } = setup();
  inputs.push("KEY", "demo-value", "RENAMED", "", "RENAMED", "replaced", "OTHER", undefined, "Cancel", "Delete");
  await keys.edit();
  await keys.edit("KEY");
  await keys.copy("RENAMED");
  await keys.edit("RENAMED");
  await keys.edit("RENAMED");
  await keys.remove("RENAMED");
  await keys.copy("RENAMED");
  assert.deepEqual(clipboard, ["RENAMED=demo-value", "RENAMED=replaced"]);
  assert.doesNotMatch(JSON.stringify(prompts), /demo-value|replaced/);
  await keys.remove("RENAMED");
  assert.equal(records.size, 0);
});

test("requirements preserve pins, reject duplicate edits and copy in sidebar order", async () => {
  const { ctx, requirements, records, inputs, clipboard, selection, prompts } = setup();
  inputs.push("langgraph", "fastapi==0.115.0", "langgraph", "httpx>=0.27", "Delete");
  await requirements.edit();
  await requirements.edit();
  assert.ok(prompts[0].validateInput?.("one\ntwo"));
  await requirements.edit("fastapi==0.115.0");
  selection.push("fastapi==0.115.0", "langgraph");
  await requirements.copy();
  await requirements.edit("langgraph");
  await requirements.copy("httpx>=0.27");
  await requirements.remove("fastapi==0.115.0");
  assert.deepEqual(clipboard, ["langgraph\nfastapi==0.115.0", "httpx>=0.27"]);
  assert.deepEqual(await new PersonalList(ctx, "dock.requirements").getChildren(), ["httpx>=0.27"]);
  assert.equal(records.size, 0);
});

test("corrupt secret data cannot appear in errors or be overwritten", async () => {
  const { keys, records } = setup();
  records.set("dock.apiKeys", "sensitive text");
  await assert.rejects(keys.edit(), { message: "Dock could not read the saved API keys." });
  assert.equal(records.get("dock.apiKeys"), "sensitive text");
});
