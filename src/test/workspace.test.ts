import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import { checkLocation, collidesWith, createTarget, defaultWorkspaceLocation, needsExtension, opensAsText, resolveLocations, validateEntryName } from "../core/workspace";

test("default location is Documents/Dock, and it is only the recommendation until chosen", () => {
  const home = path.resolve("/home/ada");
  assert.equal(defaultWorkspaceLocation(home), path.join(home, "Documents", "Dock"));
  const r = resolveLocations({ defaultLocation: "", additional: [] }, home);
  assert.deepEqual(r, [{ path: path.join(home, "Documents", "Dock"), isDefault: true, isRecommended: true }]);
});

test("resolveLocations: chosen default first, additional after, duplicates and spelling variants removed, ~ expanded", () => {
  const home = path.resolve("/home/ada");
  const a = path.resolve("/work/a");
  const r = resolveLocations({ defaultLocation: a, additional: [a + path.sep, path.join(a, "..", "a"), "~/Notes", "  ", "/work/b"] }, home);
  assert.deepEqual(r.map((x) => x.path), [a, path.join(home, "Notes"), path.resolve("/work/b")]);
  assert.deepEqual(r.map((x) => [x.isDefault, x.isRecommended]), [[true, false], [false, false], [false, false]]);
});

test("checkLocation", () => {
  assert.equal(checkLocation("").ok, false);
  assert.equal(checkLocation(path.parse(process.cwd()).root).ok, false, "never a whole drive");
  assert.equal(checkLocation(path.resolve("/a/.git/hooks")).ok, false);
  const ok = checkLocation("~/Dock", "/home/ada");
  assert.ok(ok.ok && ok.path === path.join("/home/ada", "Dock"));
});

test("validateEntryName: good names, subfolders, trailing slash for folders", () => {
  assert.deepEqual(validateEntryName("notes.md", "file").segments, ["notes.md"]);
  assert.equal(validateEntryName("notes.md", "file").error, undefined);
  assert.deepEqual(validateEntryName("docs/api/readme.md", "file").segments, ["docs", "api", "readme.md"]);
  assert.deepEqual(validateEntryName("src/", "folder").segments, ["src"]);
  assert.equal(validateEntryName(".env", "file").error, undefined);
  assert.equal(validateEntryName("名前 ñ.txt", "file").error, undefined, "unicode is fine");
});

test("validateEntryName: empty, traversal, absolute paths, backslashes, empty segments", () => {
  for (const bad of ["", "   ", "../x", "a/../b", "./x", "/etc/passwd", "C:\\x", "C:/x", "a\\b", "a//b", "a/", "..", "."]) {
    assert.ok(validateEntryName(bad, "file").error, JSON.stringify(bad));
  }
  assert.ok(validateEntryName("C:x", "file", { platform: "win32" }).error, "a drive letter alone is a path on Windows");
  assert.equal(validateEntryName("a:b.txt", "file", { platform: "linux" }).error, undefined, "but a normal name on Linux");
  assert.match(validateEntryName("", "file").error ?? "", /Enter a file name/);
  assert.match(validateEntryName("", "folder").error ?? "", /Enter a folder name/);
  assert.match(validateEntryName("../x", "file").error ?? "", /leave the folder/);
});

test("validateEntryName: Windows rules only apply on Windows", () => {
  const w = (n: string): string | undefined => validateEntryName(n, "file", { platform: "win32" }).error;
  const l = (n: string): string | undefined => validateEntryName(n, "file", { platform: "linux" }).error;
  for (const bad of ["a:b.txt", "a?b", "a*b", 'a"b', "a<b", "a|b", "con", "NUL.txt", "com1.log", "LPT9", "name."]) {
    assert.ok(w(bad), `win32 should reject ${bad}`);
  }
  for (const fine of ["a:b.txt", "con", "nul.txt", "a?b"]) assert.equal(l(fine), undefined, `linux allows ${fine}`);
  assert.equal(w("name "), undefined, "spaces at the ends are trimmed before checking");
  assert.equal(w("console.log"), undefined, "reserved only when the whole base name matches");
  assert.ok(validateEntryName("x".repeat(300), "file", { platform: "linux" }).error, "too long on every platform");
  assert.equal(validateEntryName("é".repeat(127), "file", { platform: "linux" }).error, undefined, "254 bytes");
  assert.ok(validateEntryName("é".repeat(128), "file", { platform: "linux" }).error, "256 bytes");
  assert.ok(validateEntryName("a".repeat(40), "file", { platform: "win32", destination: "C:\\" + "d".repeat(230) }).error, "total path too long on Windows");
});

test("needsExtension: asks only when an extension is really missing", () => {
  for (const n of ["notes", "script", "a/b/todo"]) assert.equal(needsExtension(n), true, n);
  for (const n of ["notes.md", ".env", ".gitignore", "Dockerfile", "Makefile", "LICENSE", "README", "a.b.c", "archive.tar.gz"]) assert.equal(needsExtension(n), false, n);
});

test("opensAsText and collidesWith", () => {
  assert.equal(opensAsText("a.md"), true);
  assert.equal(opensAsText("a.PNG"), false);
  assert.equal(opensAsText("Dockerfile"), true);
  assert.equal(collidesWith(["Notes.md", "a"], "notes.md"), "Notes.md", "Windows and macOS see these as the same file");
  assert.equal(collidesWith(["Notes.md"], "notes2.md"), undefined);
});

test("createTarget: only something the person clicked means 'there'; the buttons at the top mean the Dock workspace location", () => {
  // the toolbar buttons and the command palette call the command with nothing
  assert.equal(createTarget(undefined), "dock-location");
  assert.equal(createTarget(null), "dock-location");
  // the blank row, a single Dock file, a group, and odd values
  for (const v of [{ kind: "spacer" }, { kind: "dockfile", file: { id: "f" } }, { kind: "group" }, {}, "text", 5, true, [], { kind: "project" }, { kind: "file" }]) assert.equal(createTarget(v), "dock-location", JSON.stringify(v));
  // a project, a folder or file in a project, or a plain Uri (Explorer)
  assert.equal(createTarget({ kind: "project", project: { id: "p" } }), "clicked-item");
  assert.equal(createTarget({ kind: "file", uri: { fsPath: "/a" }, isDir: true }), "clicked-item");
  assert.equal(createTarget({ scheme: "file", fsPath: "/a/b" }), "clicked-item");
});
