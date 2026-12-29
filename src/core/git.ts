import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";

export function readBranch(folder: string): string | undefined {
  try {
    let gitDir = path.join(folder, ".git");
    const st = fs.statSync(gitDir);
    if (st.isFile()) {
      const m = fs.readFileSync(gitDir, "utf8").match(/^gitdir:\s*(.+)$/m);
      if (!m) return undefined;
      gitDir = path.resolve(folder, m[1].trim());
    }
    const head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    const ref = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    return ref ? ref[1] : head.slice(0, 7);
  } catch {
    return undefined;
  }
}

function run(args: string[], cwd: string, timeout: number, maxBuffer: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd, timeout, maxBuffer, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } },
      (err, stdout) => resolve(err ? undefined : stdout.toString()),
    );
  });
}

export interface GitStatus {
  dirty: boolean;
  ahead: number;
  behind: number;
}

export async function gitStatus(folder: string, timeoutMs = 6000): Promise<GitStatus | undefined> {
  const out = await run(["status", "--porcelain=v2", "--branch", "--untracked-files=normal"], folder, timeoutMs, 2_000_000);
  if (out === undefined) return undefined;
  let dirty = false;
  let ahead = 0;
  let behind = 0;
  for (const line of out.split("\n")) {
    if (!line) continue;
    if (line.startsWith("# branch.ab")) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (!line.startsWith("#")) {
      dirty = true;
    }
  }
  return { dirty, ahead, behind };
}

/** Files git would track or commit: tracked files + untracked files that are not ignored. */
export async function listCommittable(folder: string): Promise<string[] | undefined> {
  const out = await run(["ls-files", "--cached", "--others", "--exclude-standard", "-z"], folder, 15000, 64_000_000);
  if (out === undefined) return undefined;
  return out.split("\0").filter(Boolean);
}

export async function gitRemoteUrl(folder: string): Promise<string | undefined> {
  const out = await run(["remote", "get-url", "origin"], folder, 3000, 100_000);
  return out?.trim() || undefined;
}

export const isGitRepo = (folder: string): boolean => fs.existsSync(path.join(folder, ".git"));

/** true: git ignores it. false: git would save it. undefined: could not tell (not a repo, no git). */
export function isIgnored(folder: string, rel: string): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    execFile("git", ["check-ignore", "-q", "--", rel], { cwd: folder, timeout: 4000, windowsHide: true }, (err) => {
      if (!err) return resolve(true);
      const code = (err as { code?: number | string }).code;
      resolve(code === 1 ? false : undefined);
    });
  });
}

/** Clones a repository. It never waits for a password: if one is needed, it fails with a message. */
export function cloneRepo(url: string, target: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["clone", "--", url, target],
      { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 10_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, _out, stderr) => {
        if (!err) return resolve({ ok: true });
        const msg = (stderr?.toString() || err.message || "").split("\n").map((l) => l.trim()).filter(Boolean).pop();
        resolve({ ok: false, error: msg });
      },
    );
  });
}

export async function revision(folder: string): Promise<string | undefined> {
  const head = (await run(["rev-parse", "--verify", "HEAD"], folder, 4000, 512))?.trim();
  return head && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head) ? head : undefined;
}

export async function changesSince(folder: string, sha: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) throw new Error("Invalid saved revision.");
  const [committed, working] = await Promise.all([
    run(["diff", "--no-ext-diff", "--no-textconv", "--name-status", sha, "HEAD", "--", "."], folder, 6000, 2000000),
    run(["status", "--short", "--untracked-files=normal", "--", "."], folder, 6000, 2000000),
  ]);
  return { committed, working };
}
