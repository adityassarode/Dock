export type OpenMode = "thisWindow" | "newWindow" | "workspace";
export type EnvKind = "venv" | "conda" | "poetry" | "pixi" | "none";
export type ShellKind = "posix" | "powershell" | "cmd";

export interface EnvInfo {
  kind: EnvKind;
  path?: string;
  name?: string;
}

export interface RunCommand {
  id: string;
  label: string;
  command: string;
  /** Sub-folder to run in (optional). */
  cwd?: string;
  /** Included when you use "Start Project". */
  start?: boolean;
}

export interface DockProject {
  id: string;
  name: string;
  /** Full URI string. Works for local, SSH, WSL and dev-container folders. */
  uri: string;
  pinned: boolean;
  group?: string;
  /** One line to remind you where you left off. */
  note?: string;
  /** Kind of project, taken from a marker file such as package.json. */
  kind?: string;
  kindSource?: string;
  env: EnvInfo;
  envOverride?: EnvInfo;
  runCommands: RunCommand[];
  addedAt: string;
  lastOpened?: string;
  missing?: boolean;
  auto?: boolean;
  /** Kept only so old lists and imports still load. */
  tags?: string[];
}

export interface DockFile {
  id: string;
  name: string;
  uri: string;
  addedAt: string;
  lastOpened?: string;
  /** Kept at the top of the list, with pinned projects. */
  pinned?: boolean;
}

export interface DockSet {
  id: string;
  name: string;
  projectIds: string[];
}

export interface DockState {
  version: 2;
  projects: DockProject[];
  files: DockFile[];
  sets: DockSet[];
  /** Notification ids the user hid. */
  dismissed: string[];
  /** Auto-discovered paths the user removed. They are never re-added. */
  ignored: string[];
}

export interface Finding {
  severity: "high" | "medium" | "info";
  title: string;
  detail: string;
  file?: string;
  line?: number;
  /** "gitignore-fix": a .gitignore change that Dock can make. */
  fix?: "gitignore-fix";
  /** Set when the finding comes from the Git inspection, which also feeds the notifications. */
  source?: "intel";
}

export interface HeavyFolder {
  rel: string;
  bytes: number;
  files: number;
  capped: boolean;
}
