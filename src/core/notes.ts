import { GitIssue, RepoInspection, Severity } from "./gitintel";
import { Finding } from "./types";

export type NoteLevel = "problem" | "info" | "ok";
export type NoteFix = "gitignore" | "relink";

export interface Note {
  id: string;
  level: NoteLevel;
  /** Only for notes that come from the Git inspection. */
  severity?: Severity;
  projectId: string;
  projectName: string;
  title: string;
  detail: string;
  file?: string;
  line?: number;
  fix?: NoteFix;
  /** The full Git problem, for the details view and the automatic fix. */
  issue?: GitIssue;
  /** What happens when you pick the note. */
  go: "file" | "project" | "relink";
}

export interface NoteInput {
  project: { id: string; name: string; missing?: boolean };
  git?: { dirty: boolean; ahead: number; behind: number };
  intel?: RepoInspection;
  /** Results of the deep check. Undefined when it has not run for this project. */
  deep?: Finding[];
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Turns what Dock knows about a project into short notes in plain English. */
export function buildNotes(input: NoteInput): Note[] {
  const { project: p, git, intel, deep } = input;
  const base = { projectId: p.id, projectName: p.name };
  const notes: Note[] = [];
  const add = (n: Omit<Note, "projectId" | "projectName" | "id"> & { key: string }): void => {
    const { key, ...rest } = n;
    notes.push({ id: `${p.id}|${key}`, ...base, ...rest });
  };

  if (p.missing) {
    add({ key: "missing", level: "problem", title: `“${p.name}” cannot be found`, detail: "The folder was moved or deleted. Find it again so you can keep using this project.", fix: "relink", go: "relink" });
    return notes;
  }

  // Only real, current problems from git itself. A project that is not a repository gets none.
  for (const issue of intel?.issues ?? []) {
    add({
      key: `git|${issue.id}`,
      level: issue.severity === "info" ? "info" : "problem",
      severity: issue.severity,
      title: issue.title,
      detail: issue.problem,
      file: issue.kind.startsWith("secret-") ? issue.files[0] : undefined,
      fix: issue.fix ? "gitignore" : undefined,
      issue,
      go: issue.kind.startsWith("secret-") ? "file" : "project",
    });
  }
  if (intel?.state === "error") {
    add({ key: "git-error", level: "info", severity: "info", title: "Dock could not read Git here", detail: `${intel.error ?? "Git did not answer."} Dock skipped the Git checks for this project.`, go: "project" });
  }

  for (const f of deep ?? []) {
    if (!f.file || f.source === "intel") continue; // the Git inspection already covers those
    add({
      key: `deep|${f.file}|${f.line ?? 0}|${f.title}`,
      level: f.severity === "high" ? "problem" : "info",
      title: f.title,
      detail: `${f.file}${f.line ? ` (line ${f.line})` : ""}. ${f.detail}`,
      file: f.file,
      line: f.line,
      go: "file",
    });
  }

  if (git?.dirty) {
    add({ key: "dirty", level: "info", title: "Uncommitted changes", detail: "Review staged and unstaged changes in Source Control before committing.", go: "project" });
  }
  if (git && git.ahead > 0) {
    add({ key: "ahead", level: "info", title: `${plural(git.ahead, "commit", "commits")} not pushed`, detail: "They are only on this computer. Push them to keep a backup online.", go: "project" });
  }
  if (git && git.behind > 0) {
    add({ key: "behind", level: "info", title: `${plural(git.behind, "new commit is", "new commits are")} waiting online`, detail: "Someone added changes. Pull them to stay up to date.", go: "project" });
  }

  const good: string[] = [];
  const prot = intel?.protectedFiles ?? [];
  if (intel?.state === "ok" && prot.length && !intel.issues.some((i) => i.kind.startsWith("secret-"))) {
    good.push(prot.length === 1 ? `${prot[0]} is protected by .gitignore` : `${prot.length} sensitive files are protected by .gitignore`);
  }
  if (deep && !deep.some((f) => f.file && f.source !== "intel")) good.push("no keys found in your code");
  if (git && !git.dirty && git.ahead === 0 && git.behind === 0) good.push("everything is saved and pushed");
  if (good.length && !notes.some(n => n.level === "problem")) {
    const text = good.join(", ");
    add({ key: "ok", level: "ok", title: `${p.name} looks good`, detail: text.charAt(0).toUpperCase() + text.slice(1) + ".", go: "project" });
  }
  return notes;
}

export function countNotes(notes: Note[]): { problems: number; info: number } {
  return { problems: notes.filter((n) => n.level === "problem").length, info: notes.filter((n) => n.level === "info").length };
}

const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", info: "Informational" };
export const severityLabel = (s: Severity): string => SEVERITY_LABEL[s];

/** The severity a note is shown under. Notes without one (key in code, big file) count as high when they are problems. */
export const severityOf = (n: Note): Severity => n.severity ?? (n.level === "problem" ? "high" : "info");

/** The full text for "View details": project, file, severity, what is wrong, what to do, and the steps. */
export function noteDetails(n: Note): string {
  const lines: string[] = [`Project: ${n.projectName}`];
  if (n.file) lines.push(`File: ${n.file}${n.line ? ` (line ${n.line})` : ""}`);
  lines.push(`Severity: ${SEVERITY_LABEL[severityOf(n)]}`, "", `Problem: ${n.issue?.problem ?? n.detail}`);
  if (n.issue) {
    lines.push("", `Recommended action: ${n.issue.action}`);
    if (n.issue.rule) lines.push(`Matching ignore rule: ${n.issue.rule.replace(/^([^:]*):(\d+):/, "$1 line $2: ")}`);
    if (n.issue.steps.length) lines.push("", "Steps:", ...n.issue.steps.map((st, i) => `${i + 1}. ${st}`));
  }
  return lines.join("\n");
}
