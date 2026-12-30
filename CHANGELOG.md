# Changelog

## 0.4.3

- Updated the Marketplace README and user guide with 60 distinct dark-theme screenshots. New examples cover project discovery, Git notifications, resuming work, AI handoffs, starting a project set and copying selected entries.
- Added quick links by task and clarified how removing a shortcut differs from deleting a file. This release changes documentation only.

## 0.4.2

- File moves, Trash, disk cleanup, set deletion, and location setup now use the VS Code theme. Destructive choices default to Cancel. Permanent folder deletion requires a separate confirmation.
- **Add to Dock** appears once in the Command Palette and offers open folders missing from the library. **Refresh Files** is available in the Command Palette. Press Enter on a saved command to edit it and return to the list.
- Overview remembers project searches and highlights active filters. Locate missing projects or open sets directly. Narrow evaluation reports now use labeled rows and warn about mismatched case IDs.
- Editing a set preserves its primary folder. Dock checks for duplicate names when creating or renaming a set.
- Remove several workspace folders in one operation. Moving a folder onto itself leaves its position unchanged. Trash skips project roots and file shortcuts in mixed selections and checks for unsaved edits.
- **My Requirements** now rejects environment assignments in single-entry edits as well as batch imports. Terminal launches require a trusted workspace.

## 0.4.1

- The bell opens a theme-aware Notifications tab with search, project and priority filters, and inline details. Long paths wrap so you can read the complete filename.
- Review proposed ignore rules before applying them. Recheck previously scanned projects on refresh and restore individual hidden alerts.
- Both bell icons and **Check for Secrets** open the same tab. Git status now distinguishes uncommitted changes from unsaved edits.

## 0.4.0

- **Find Projects** now waits for you to select folders. Search by name, path or marker file, filter by project type, sort and review selections across filters.
- **Dock Overview** brings saved projects, next steps, services, agent sessions and evaluation reports together. Open it from Project Actions.
- Pause a project by branch and resume at a saved file and line. Review Git changes since the pause, prepare an editable AI handoff or filter the project switcher by status.
- **Start Set** lets you review startup commands and port warnings before launching separate terminals. Inspect listening ports and check local HTTP endpoints in trusted workspaces.
- Follow supported agent commands in VS Code terminals with shell integration. Compare JSON evaluation reports by case ID, pass status, latency and cost.

## 0.3.3

- Dock accepts spaces and tabs around `=` in pasted API keys and trims outer whitespace when you add, edit or copy a value. Quoted spaces and extra `=` characters stay intact. Previously saved keys also copy cleanly.
- Requirements such as `fastapi == 0.115.0` and `fastapi==0.115.0` now appear once and copy as `fastapi==0.115.0`. Spacing in environment markers, comments and direct URLs is preserved.

## 0.3.2

- Paste multiple API keys or requirements from the clipboard. Review the checked entries before saving. Dock hides key values, skips existing entries and reports invalid line numbers without showing their contents.
- Right-click a row to copy the entire list or choose individual entries with checkboxes. Both lists copy in sidebar order, including nonadjacent selections.
- Added **Ctrl+V** (**⌘V** on macOS) for pasting while a personal list has focus.

## 0.3.1

- Simplified the Projects toolbar to Add, Notifications, Switch Project, and **Project Actions**. The sliders menu includes Refresh, Collapse All Projects, and file creation. The **…** beside Dock controls which views are visible.
- Removed the blank first row and shortened the project count to leave more room in narrow sidebars.
- Project folders now open and close visually as you expand and collapse them. Files and folders inside a project follow your VS Code file icon theme.
- Replaced large empty-list buttons with inline links. The copy button in each personal section header appears when you select entries.

## 0.3.0

### Added

- **My API Keys** stores names and values in VS Code SecretStorage. Values stay masked in the sidebar. Copy one key or several as `NAME=value` lines for a local `.env` file.
- **My Requirements** saves package lines across projects. Copy selected packages in sidebar order with version constraints intact.
- Both lists support editing, deletion with confirmation, and **Ctrl+C** (**⌘C** on macOS). Copying entries leaves project files and installed packages unchanged.

### Changed

- Renamed the saved library **Projects** to distinguish it from **Open Folders**. A gold star marks the primary workspace folder.
- Updated the getting started tour, Marketplace description, README, and user guide with dark-theme screenshots and examples.

## 0.2.2

- Consolidated the 0.1.4 notes under 0.2.0 in the published changelog. Extension behavior stayed the same.

## 0.2.1

- Removed an obsolete README question about changing the sidebar title size. Extension behavior stayed the same.

## 0.2.0

- Made the getting started tour open once for new and existing users.
- Revised the Marketplace description and added a demo GIF and higher-resolution screenshots.

## 0.1.4 — Historical notes

The [original changelog](https://github.com/adityassarode/Dock/blob/v0.2.0/CHANGELOG.md) recorded these changes under 0.1.4. They shipped with 0.2.0.

### Project discovery

- Expanded **Find My Projects** to search near saved projects, in Dock workspace locations, under Documents, and in the home folder. Results include nested projects.
- Separated new projects from saved ones and reported inaccessible locations and incomplete scans.
- Fixed duplicate results for symbolic links, renamed entries, and equivalent paths. A lone `.gitignore` file no longer identifies a project.

### Git checks

- Replaced generic missing-`.gitignore` warnings with checks against Git’s tracking and ignore rules, including global rules, nested files, and exceptions.
- Distinguished tracked credentials from unignored files that could enter a future commit. Added checks for likely secrets in example files and for dependency, cache, and build folders.
- Grouped findings by severity. Suggested ignore fixes preserve line endings and ask Git to verify the result. Commands to untrack files require manual review and execution.

### Sidebar and file creation

- Added pinning for individual files alongside pinned projects.
- Added toolbar buttons for creating files and folders in a configurable default location. Creating from a folder’s context menu uses that folder.
- Added destination previews, name validation, and overwrite protection.
- Moved **Refresh** beside the bell, added progress and error reporting, and prevented overlapping scans.
- Updated the Dock logo and Marketplace badges.

## 0.1.2

- First public release.

## 0.1.0 — Prototype

- Introduced a sidebar for registering folders, browsing files, and searching projects. The [initial prototype](https://github.com/adityassarode/Dock/pull/1) could open a project in the current window, a new window, or the current workspace.

## Archived development notes

The original changelog used the following labels before 0.2.0. They have no matching Git tags, so they are listed separately from the release sequence.

### 1.2.0

- Flattened the project list and added status dots, pinned stars, and inline file and folder actions.
- Replaced separate problem lists with a notification bell. Findings link to affected files and offer fixes or dismissal where available.
- Added individual file bookmarks, cloning from a Git URL, **Free Up Space**, and **Stop Project**.
- Added **Show Dock Log** and **Report a Problem**.

### 1.1.1

- Updated project icons and made problem reports easier to understand with file names and line numbers.

### 1.1.0

- Introduced the native project list, project notes, **Start Project**, project sets, and **Open on Web**.
- Added **Find My Projects**, import from Project Manager, **Check for Secrets**, and **Speed Up VS Code**.
