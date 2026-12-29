# Dock user guide

[Back to Dock](../README.md) · [Screen recording](../images/walkthrough.mp4) · [Shortcuts and settings](#shortcuts-and-settings) · [Troubleshooting](#troubleshooting)

Open the Command Palette with **Ctrl+Shift+P** on Windows or Linux, or **⇧⌘P** on macOS. Type `Dock:` to list commands. **Dock: Take the Tour** starts the walkthrough inside VS Code.

## Build your library

The **+** button beside Projects and **Dock: Add to Dock** open the same menu. Open workspace folders that you have already saved are excluded from **Add Open Folders**. **Dock: Refresh Files** reloads the project tree without running Git checks.

| Starting point | Action |
| --- | --- |
| A folder or file in Explorer | Right-click it and choose **Add to Dock**. |
| Several repositories on disk | Run **Find My Projects…**, review the results, and add the selected projects. |
| A Git remote | Use **Add from Git URL…** to clone it and add the local copy. |
| An existing Project Manager library | Run **Import from Project Manager…**. |
| A directory where you regularly create projects | Use **Watch a Folder for New Projects…** to register it and scan it immediately. |

**Find My Projects** looks near existing projects, in your Dock locations, and in common directories. Use **Scan another folder…** to search elsewhere. Each new scan starts with no automatic selections. Type part of a folder name, path, or marker filename. Select a type and choose how to sort the results. **Review selection** brings your choices together across filters. Expand **Already in Dock** and **Where Dock looked** to check what it found and which locations it scanned.

![Add to Dock offers a folder, an individual file, project discovery, cloning from Git, or a new project.](../images/add-menu.png)

For an existing remote, choose **Add from Git URL…**. Paste the repository URL and select a destination for the clone.

<img src="../images/clone.png" width="640" alt="The clone prompt with an example GitHub repository URL." />

Use **Find My Projects** when you want to review additions. Watched roots can add projects automatically at startup. Disable `dock.autoDiscover` to stop those automatic additions.

## Read the sidebar

The **…** beside **Dock** shows or hides views. Hover over **Projects** to add an item, check notifications, switch projects, or open **Project Actions** with the sliders icon. That menu includes **Refresh** and **Collapse All Projects**.

The upper list contains the projects and individual files you’ve saved. A blue folder marks a project. A green dot means the project is active. An amber dot takes priority when Git reports work or a risk that needs attention. Icons inside a project follow your Explorer file icon theme.

<img src="../images/project-tree.png" width="360" alt="Atlas API expanded in Projects with src/routes.py selected." />

- **Pins** keep projects and individual files near the top. A star on the right marks a pinned entry.
- **Groups** organize the list. Right-click a project and choose **Organize → Move to Group…**. Pinned projects stay above their groups.
- **Sets** save combinations of projects to open together. One project can belong to several sets.
- **Open Folders** appears when the current workspace has multiple folders. The first one is marked **Primary**. Reorder folders or choose **Make Primary Folder** to change which comes first. Some tools use that folder as their default working directory.

Right-click a saved project to choose how to open it, launch a terminal, change its group, or check its Git status. Right-click a folder under **Open Folders** to change which folder is primary or remove it from the current workspace.

<img src="../images/project-actions.png" width="310" alt="Project context menu with window, workspace, terminal, Git, and file commands." />
<img src="../images/workspace-actions.png" width="215" alt="Workspace folder menu with Make Primary Folder and Remove from Workspace." />

### Follow the recording

The example starts in `Orbit Web/src/search.ts`. To check the server’s parameter names, expand **Atlas API → src** and open **routes.py**. Both tabs stay available in the same window.

To work on both projects longer, choose **Set Note…** on Atlas API and enter *Check pagination on the search endpoint*. Open the switcher and type `pagination`. Choose **+** beside the match to add Atlas API to the current workspace. **Enter** opens the selected project in this window instead. The other buttons open a new window or a terminal.

<img src="../images/set-note.png" width="640" alt="Set Note for Atlas API with a reminder to check pagination on the search endpoint." />

The switcher searches names and displayed details. A saved note replaces the folder path in the detail line. If a path search misses a project, try its name or a word from the note.

## Pause and resume

Run **Dock: Pause Project…** with a project file active. Enter the next step and save your edits separately. Dock records the relative path, line, next step, and available Git branch and commit. Updating a pause from Overview keeps the same branch’s saved location. Pauses stay out of library exports.

In **Dock: Open Dock Overview**, search by the next step or saved file and choose **Resume**. Dock prefers the current branch’s pause. If only another branch has a pause, Dock asks before opening the file on the current checkout. **Clear pause** removes the displayed reminder. **View changes** compares the saved commit with HEAD and separately lists the current working tree, including edits already present when you paused.

The switcher and Overview accept `@paused`, `@dirty`, `@unpushed`, `@missing`, and `@terminal`. Combine filters with words, for example `@paused @dirty pagination`. **Prepare AI Handoff…** opens a Markdown draft with your next step, Git details, and relative paths for the saved file and visible project editors. Review it before sharing.

## Manage project sets

Run **Create Set…**, select the projects, and name the set, for example *Local stack*. Run **Open Set…** to open the available local folders in a multi-root workspace. Dock writes a workspace file in its own storage. Missing and remote folders are skipped.

<img src="../images/open-set.png" width="640" alt="The set picker lists Local stack and Search services with their project counts." />

Use the set’s context menu to open it in this window or a new one, change its members, rename it, or delete it. The first project stays primary when you edit the list unless you remove it. Give each set a unique name. Deleting a set leaves the projects on disk.

<img src="../images/set-actions.png" width="255" alt="Set menu with actions to open or start the set, change its members, rename it, or delete it." />

### Start services

In a trusted workspace, mark startup commands on each project, then right-click the set and select **Start Set…**. Review each folder and command before confirming. Dock skips projects with open Dock startup terminals, missing folders, or no startup commands. Commands with detected port conflicts start unchecked. A port can become occupied after review. Use **Ports and Terminals…** to inspect listeners and return to a terminal.

In **Services → Configure…**, enter up to 12 comma-separated read-only endpoints such as `3000/health, 8000/ready`. Clear the field to remove them. Dock remembers them for this workspace. **Check now** makes an HTTP GET to each endpoint on `127.0.0.1` on the extension host. Each request times out after three seconds. Only 2xx responses count as healthy. Dock ignores response bodies and redirects. Startup and checks require a trusted workspace.

![Two sample service checks return HTTP 200 and HTTP 503, with response times.](../images/services.png)

## Monitor terminal agents

Open **Dock: Agent Sessions** and start a supported CLI in a VS Code integrated terminal with shell integration enabled. Dock tracks Codex, Claude, Gemini, Copilot, OpenCode, and Aider using shell execution events in trusted workspaces. **Terminal** returns to the session. Dock shows elapsed time and completion status for the current window session. Sessions that started before activation, chat views, and external terminals are outside this list.

![Two simulated agent commands running in separate VS Code terminals for Atlas API and Orbit Web.](../images/agent-sessions.png)

## Compare evaluation reports

Run **Dock: Evaluations → Compare reports…**. Choose a baseline JSON file, then a candidate from the same dataset. Each file must be local, UTF-8, and at most 10 MB. Use stable unique IDs with boolean outcomes. Latency in milliseconds and dollar cost are optional.

```json
[
  { "id": "search-empty", "pass": true, "latencyMs": 210, "cost": 0.002 },
  { "id": "search-retry", "pass": false }
]
```

Dock also reads arrays under `cases`, `results`, and Promptfoo-style `results.results`, including cases with a boolean `success`. The dashboard warns when the two reports have no matching IDs. Narrow editors show each case as labeled rows. A pass followed by a failure is a regression. The reverse is a recovery. Added and removed cases have separate filters. Missing metrics are excluded from their averages. **Clear** drops the comparison without changing either file.

## Copy personal entries

**My API Keys** and **My Requirements** are available across projects. Choose **+** for one entry.

### Paste several entries

1. Copy one block of `NAME=value` lines or one block of package lines. In Dock, click the clipboard icon in the matching section. With a row focused, **Ctrl+V** (**⌘V** on macOS) also works.
2. Uncheck any entries you want to omit. The API key preview shows only names. Press **Enter** to save or **Esc** to cancel.
3. Dock appends new entries in their original order. It skips blank lines, full-line comments, identical repeats and entries already saved. If a line is invalid or a new variable has conflicting values, correct the indicated line and paste again. Nothing is saved until the batch passes validation.

<img src="../images/paste-api-keys.png" width="600" alt="Reviewing six API key names before saving, with all values hidden." />

Variable names start with a letter or underscore and contain only letters, numbers and underscores. An optional `export` prefix is accepted. Dock accepts `NAME=value`, `NAME =value`, `NAME= value` and `NAME = value`. It trims outer whitespace and splits at the first `=`. Quotes, spaces inside the value, `#` and additional equals signs stay intact. To keep leading or trailing spaces, enclose the value in quotes. Use one line per key. Check the quoting rules of your dotenv parser before pasting into a project.

<img src="../images/paste-requirements.png" width="600" alt="Six checked requirements with version pins and extras in the Add Requirements picker." />

Dock removes spaces around extras and version operators, so `fastapi == 0.115.0` becomes `fastapi==0.115.0` and `uvicorn [ standard ]` becomes `uvicorn[standard]`. Entries that differ only by this spacing appear once. Environment markers and direct URLs retain their formatting.

### Copy one, several or all

- **One row** — Select it and press **Ctrl+C** (**⌘C** on macOS), or use the row’s copy button.
- **Any combination** — Click row 1, then hold **Ctrl** (**⌘** on macOS) and click rows 5 and 6. Use **Shift** for a continuous range. Press **Ctrl+C** or **⌘C**, or click the copy icon beside the section title.
- **Checkboxes** — Right-click a row and choose **Choose API Keys to Copy…** or **Choose Requirements to Copy…**. Check the entries you want, then press **Enter**.
- **The entire list** — Right-click any row and choose **Copy All API Keys** or **Copy All Requirements**. You can also select all with **Ctrl+A** or **⌘A** and copy.

Dock copies one line per entry in sidebar order. Paste the resulting text where you need it.

Use the pencil to edit an entry. When renaming a key, leave the password input empty to retain the existing value. Right-click a row to delete it and confirm in the picker. Deleting a key leaves any pasted copies and the provider credential in place.

<img src="../images/edit-key.png" width="640" alt="Edit API Key prompt with a blank password field to retain the saved value." />

<img src="../images/confirm-key.png" width="640" alt="The themed delete prompt defaults to Cancel and explains that the provider key stays active." />

VS Code SecretStorage holds the API keys. Requirements use ordinary VS Code extension storage, so keep credentials out of package URLs. Clipboard managers may save what you copy. Neither list writes files, runs a package manager, or appears in project exports.

## Run project commands

1. Right-click the project and choose **Run and Configure → Edit Commands…**. Select a saved command and press **Enter** to edit it. Save commands that work in that directory, for example `npm run dev` and `npm test`.
2. Use **Run Command…** for one command. Use **Start Project** for your usual selection. If no startup commands are configured yet, Dock asks which ones to remember.
3. Check each command before enabling it, especially after importing a list. Future starts can run saved commands immediately. Each startup command gets its own terminal.
4. **Stop Project** closes terminals started for that project. A process that detached from its terminal may keep running.

<img src="../images/run-command.png" width="640" alt="Run Command offers saved commands, a detected pytest command, and a custom command." />

For Python projects, use **Set Python Environment…** to change the environment. Turn off `dock.terminal.activateEnvironment` if your shell already handles activation.

## Files and disk space

**Create New File** and **Create New Folder** use the folder you right-click. The same commands in **Project Actions** use your Dock location, initially `Documents/Dock`. Run **Manage Workspace Locations…** to change it. Type `docs/notes.md` to create intermediate folders as needed.

Right-click a file inside a project for **Open to the Side**, **Rename…**, and **Copy Relative Path**. Check the target before moving a file to the Trash.

<img src="../images/file-actions.png" width="265" alt="File actions include copying a relative path, revealing the file, and moving it to the Trash." />

| Action | Effect |
| --- | --- |
| **Remove from Dock** | Removes a saved entry. The original remains on disk. |
| **Remove from Workspace** | Removes a folder from the open workspace. It stays in your library. |
| Drag a file to another folder | Moves the actual file on disk. |
| **Move to Trash** | Removes the selected filesystem item. |
| **Speed Up VS Code…** | Updates workspace folder settings to exclude selected directories from search and file watching. |
| **Free Up Space…** | Lists potentially rebuildable folders by size. Review every selection before continuing. Older projects may be preselected. **Delete Forever** requires a second confirmation and is permanent. |

## Git checks and privacy

**Show Notifications** opens the same editor tab as the Projects bell. **Inbox** counts active alerts across saved projects. Search titles, project names and file paths, then narrow the results by project or priority. **Hidden** lets you restore one dismissed alert or all of them. **Checked** lists positive results from completed checks.

Expand an alert to see the full message. **Open file** jumps to the reported line when available. **Show project** reveals the folder in the Dock sidebar. **Refresh** updates Git status and folder availability. In trusted workspaces, it also repeats the secret checks already run during this session.

**Review fix** shows the proposed patterns. **Apply to .gitignore** adds the rules and asks Git to verify the result. [See an example review](../images/notification-review.png). A file already tracked by Git stays tracked. If a credential has leaked, rotate it with its provider before cleaning up the repository.

**Check for Secrets** looks for recognized credentials and large files in a local project. Scans can miss secrets. Inspect staged changes before committing. Use **Clear Secret Check Results** to clear findings and **Show Hidden Notifications Again** to restore dismissed alerts.

Dock stores its library in VS Code extension storage. **Export Projects…** writes a JSON file containing project and file entries, including paths, notes, and saved commands. It excludes sets and file contents. **Import Projects…** adds entries whose paths are new to the library. Copy or clone the repositories separately when moving machines.

Dock sends no usage telemetry. Actions such as cloning repositories, opening external links, and running your own commands can make network requests. Keep credentials out of notes and saved commands.

## Shortcuts and settings

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Open the switcher from anywhere | Ctrl+Alt+O | ⌘⌥O |
| Open the selected project here | Shift+Enter | ⇧Enter |
| Open the selected project in a new window | Ctrl+Enter | ⌘Enter |
| Rename a nested file or folder | F2 | F2 |
| Move a nested file or folder to Trash | Delete | ⌘Backspace |

The last four shortcuts apply when the project tree has focus. In Settings, search for `@ext:adityassarode.dock`.

| Setting | Default | Purpose |
| --- | --- | --- |
| `dock.clickBehavior` | `expand` | Expand a project, open it here, or open a new window |
| `dock.reuseEmptyWindow` | `true` | Reuse the current window if it has no open folder |
| `dock.sortBy` | `manual` | Manual, recent, or alphabetical order |
| `dock.files.hide` | Five names | Hide entries such as `.git` and `node_modules` in Dock |
| `dock.files.confirmMove` | `true` | Confirm file moves |
| `dock.watchedRoots` | `[]` | Directories to scan for projects |
| `dock.autoDiscover` | `true` | Add new projects from watched roots at startup |
| `dock.scanDepth` | `3` | Directory scan depth |
| `dock.attention.enabled` | `true` | Background project checks |
| `dock.safety.autoCheck` | `true` | Run a secret check on the current project |
| `dock.safety.showInProblemsPanel` | `true` | Show findings in Problems |
| `dock.safety.largeFileMB` | `50` | Large-file warning threshold in MB |
| `dock.cleanup.daysUnused` | `60` | Preselection in Free Up Space |
| `dock.terminal.activateEnvironment` | `true` | Python environment activation |
| `dock.showStatusBar` | `true` | Show the current project in the status bar |
| `dock.storage.defaultLocation` | Empty | Use Documents/Dock until a location is chosen |
| `dock.storage.additionalLocations` | `[]` | Extra destinations for new files and folders |

## Troubleshooting

**Why did clicking a project replace my window?** Set `dock.clickBehavior` to `expand` to browse on click. Use **Open in This Window** when you want to switch.

**Why did Open in New Window reuse this window?** Set `dock.reuseEmptyWindow` to `false` if you also want a separate window when the current one has no folder open.

**Why is a folder missing?** Choose **Find Folder Again…** if you moved a project. For a hidden directory inside a project, check `dock.files.hide` and run **Refresh**.

**Why are there no Git findings?** The project needs a local Git repository and Git must be available to the extension host. Check `dock.attention.enabled`, then run **Refresh**. Git inspection and secret scanning require local folders.

For more help, run **Show Dock Log** or **Report a Problem**. Remove private paths and credentials before sharing a [bug report](https://github.com/adityassarode/Dock/issues).
