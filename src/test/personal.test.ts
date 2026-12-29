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

type Choice = { label: string; picked: boolean };

for (const type of ["keys", "requirements"] as const) {
  test(type + ": paste six, copy 1, 5 and 6, copy all and copy an unselected row", async () => {
    const state = setup();
    const list = state[type];
    const lines = type === "keys"
      ? ["AAA=first==", "BBB=two", "CCC=three", "DDD=four", "EEE=5#five", 'FFF="value 6"']
      : ["fastapi==0.115.0", "langgraph", "httpx>=0.27", "pydantic", "uvicorn[standard]", 'numpy; python_version >= "3.11"'];
    const labels = type === "keys" ? lines.map(line => line.split("=")[0]) : lines;
    fake.env.clipboard.readText = async () => ["# sample", "", ...lines, "", lines[0]].join("\r\n");
    fake.window.showQuickPick = async (rows: Choice[], options: { canPickMany: boolean }) => {
      assert.equal(options.canPickMany, true);
      assert.deepEqual(rows, labels.map(label => ({ label, picked: true })));
      return [...rows].reverse();
    };
    await list.paste();
    assert.deepEqual(await list.getChildren(), labels);
    assert.equal(state.contexts.get((type === "keys" ? "dock.apiKeys" : "dock.requirements") + ".hasEntries"), true);
    assert.deepEqual(state.clipboard, []);
    if (type === "keys") {
      assert.equal(state.ctx.globalState.get("dock.apiKeys"), undefined);
      assert.equal(state.records.size, 1);
    } else {
      assert.equal(state.records.size, 0);
    }
    state.selection.push(labels[5], labels[0], labels[4]);
    await list.copy();
    await list.copyAll();
    await list.copy(labels[2]);
    const subset = [lines[0], lines[4], lines[5]].join("\n");
    assert.deepEqual(state.clipboard, [subset, lines.join("\n"), lines[2]]);

    state.selection.length = 0;
    fake.window.showQuickPick = async (rows: Choice[]) => {
      assert.deepEqual(rows, labels.map(label => ({ label, picked: false })));
      return [rows[4], rows[5], rows[0]];
    };
    await list.chooseToCopy();
    assert.equal(state.clipboard[3], subset);
    fake.window.showQuickPick = async () => undefined;
    await list.chooseToCopy();
    assert.equal(state.clipboard.length, 4);
  });

  test(type + ": cancel paste, choose a subset, skip duplicates and preserve existing entries", async () => {
    const state = setup();
    const list = state[type];
    const lines = type === "keys" ? ["FIRST=one", "SECOND=two", "THIRD=three"] : ["one", "two", "three"];
    fake.env.clipboard.readText = async () => lines.join("\n");
    fake.window.showQuickPick = async () => undefined;
    await list.paste();
    await list.copyAll();
    assert.deepEqual(state.clipboard, []);
    assert.deepEqual(await list.getChildren(), []);
    fake.window.showQuickPick = async (rows: Choice[]) => [rows[0], rows[2]];
    await list.paste();
    await list.copyAll();
    assert.deepEqual(state.clipboard, [[lines[0], lines[2]].join("\n")]);
    fake.env.clipboard.readText = async () => [type === "keys" ? "FIRST=changed" : "one", ...lines.slice(1)].join("\n");
    fake.window.showQuickPick = async (rows: Choice[]) => {
      assert.deepEqual(rows.map(row => row.label), [type === "keys" ? "SECOND" : "two"]);
      return rows;
    };
    await list.paste();
    await list.copyAll();
    assert.equal(state.clipboard[1], [lines[0], lines[2], lines[1]].join("\n"));
  });
}

test("bad lines and conflicting pasted keys are rejected before preview without exposing values", async () => {
  const { keys, requirements, records } = setup();
  const warnings: string[] = [];
  fake.window.showWarningMessage = async (message: string) => { warnings.push(message); };
  fake.window.showQuickPick = () => assert.fail("invalid data must not reach the picker");
  for (const line of ["BAD KEY=private", "bad-private", "VAR=", "VAR=private2", "OTHER=private\0"]) {
    fake.env.clipboard.readText = async () => "VAR=private\n" + line;
    await keys.paste();
  }
  fake.env.clipboard.readText = async () => "fastapi==0.115.0\nexport VAR=private";
  await requirements.paste();
  assert.equal(warnings.length, 6);
  assert.ok(warnings.every(message => message.includes("Line 2") && !message.includes("private")));
  assert.equal(records.size, 0);
  assert.deepEqual(await requirements.getChildren(), []);
});

test("paste rechecks names after review and copy rejects stale selections", async () => {
  const { keys, records, clipboard, selection } = setup();
  fake.env.clipboard.readText = async () => "export ONE=pasted\rTWO=value==";
  fake.window.showQuickPick = async (rows: Choice[]) => {
    records.set("dock.apiKeys", JSON.stringify([{ name: "ONE", value: "from-another-window" }]));
    return rows;
  };
  await keys.paste();
  await keys.copyAll();
  selection.push("TWO", "MISSING");
  fake.window.showWarningMessage = async () => undefined;
  await keys.copy();
  assert.deepEqual(clipboard, ["ONE=from-another-window\nTWO=value=="]);
});

test("paste accepts flexible spacing around assignments and keeps quoted content and padding", async () => {
  const { keys, records, clipboard } = setup();
  fake.env.clipboard.readText = async () => [
    "GOOGLE_API_KEY =your_key", "OPENAI_API_KEY = your_key", "GROQ_API_KEY= your_key",
    "  export\tTOKEN \t=\t a=b== \t", 'Q =  "  part #1 = value  "  ', "RAW = part one #two",
    "TOKEN=a=b==", "  OPENAI_API_KEY=your_key  ",
  ].join("\r\n");
  fake.window.showQuickPick = async (rows: Choice[]) => rows;
  await keys.paste();
  await keys.copyAll();
  const expected = [
    "GOOGLE_API_KEY=your_key", "OPENAI_API_KEY=your_key", "GROQ_API_KEY=your_key",
    "TOKEN=a=b==", 'Q="  part #1 = value  "', "RAW=part one #two",
  ];
  assert.deepEqual(clipboard, [expected.join("\n")]);
  const stored = JSON.parse(records.get("dock.apiKeys")!) as { name: string; value: string }[];
  assert.deepEqual(stored.map(e => e.name + "=" + e.value), expected);
});

test("requirements normalize pins, extras and ranges without rewriting marker, URL or comment text", async () => {
  const { requirements, clipboard } = setup();
  const url = "demo @ https://example.org/demo.whl?x=a==b#sha256=abc";
  const marker = '; python_version >= "3.11" and os_name == "posix"';
  fake.env.clipboard.readText = async () => [
    "langgraph", "fastapi ==0.115.0", "fastapi== 0.115.0", "fastapi == 0.115.0",
    "uvicorn[standard]", " uvicorn [ standard ] ", "demo [ web, test ] >= 1.0 , < 2 , != 1.5 " + marker,
    "other ~= 2.1  # keep == spaces", url, "lib ( >= 2 , <= 3 )", "exact === dev",
  ].join("\n");
  fake.window.showQuickPick = async (rows: Choice[]) => rows;
  await requirements.paste();
  const expected = [
    "langgraph", "fastapi==0.115.0", "uvicorn[standard]", "demo[web,test]>=1.0,<2,!=1.5 " + marker,
    "other~=2.1  # keep == spaces", url, "lib(>=2,<=3)", "exact===dev",
  ];
  assert.deepEqual(await requirements.getChildren(), expected);
  await requirements.copyAll();
  assert.deepEqual(clipboard, [expected.join("\n")]);
});

test("single entry forms apply the same whitespace and duplicate rules when adding and editing", async () => {
  const { keys, requirements, inputs, clipboard, prompts } = setup();
  inputs.push("  TOKEN\t", "  demo==  ", "TOKEN", "  ' a b '  ", "  fastapi\t==  0.115.0 ", "other >= 1");
  await keys.edit();
  await keys.copyAll();
  await keys.edit("TOKEN");
  await keys.copyAll();
  await requirements.edit();
  await requirements.edit();
  assert.ok(prompts.at(-1)?.validateInput?.("fastapi ==0.115.0"));
  inputs.push("other >= 2, < 3");
  await requirements.edit("other>=1");
  await requirements.copyAll();
  assert.deepEqual(clipboard, ["TOKEN=demo==", "TOKEN=' a b '", "fastapi==0.115.0\nother>=2,<3"]);
});

test("copy cleans up previously saved entries without rewriting secrets or settings", async () => {
  const { keys, requirements, records, ctx, clipboard } = setup();
  const original = JSON.stringify([{ name: "TOKEN", value: "  demo== " }]);
  records.set("dock.apiKeys", original);
  const saved = ["fastapi == 0.115.0", "fastapi==0.115.0", "uvicorn[standard]"];
  await ctx.globalState.update("dock.requirements", saved);
  await keys.copyAll();
  await requirements.copyAll();
  assert.deepEqual(clipboard, ["TOKEN=demo==", "fastapi==0.115.0\nuvicorn[standard]"]);
  assert.equal(records.get("dock.apiKeys"), original);
  assert.deepEqual(ctx.globalState.get("dock.requirements"), saved);
});

test("single requirements reject variable assignments just like batch paste", async () => {
  const { inputs, prompts, requirements } = setup();
  inputs.push("  export KEY = example  ", "package == 1.0");
  await requirements.edit();
  assert.ok(prompts[0].validateInput?.("KEY=example"));
  assert.ok(!prompts[0].validateInput?.("package == 1.0"));
  await requirements.edit();
  assert.deepEqual(await requirements.getChildren(), ["package==1.0"]);
});
