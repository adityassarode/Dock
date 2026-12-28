# Changelog

## Unreleased

### Documentation and Marketplace

- Updated the Marketplace description and keywords to cover browsing across repositories, searching by note, opening project sets, and running saved commands.
- Kept the original demo GIF and added VS Code screenshots of project discovery, note search, the workspace sidebar, project sets, saved commands, file creation, and Git notifications.
- Added a [user guide](docs/guide.md) with a dark-theme sidebar screenshot, a screen recording, keyboard shortcuts, all extension settings, and troubleshooting steps. It explains what changes on disk, how project exports work, and what to review before sharing them.

### Packaging and tests

- Kept the guide and its media outside the extension package. Added tests for documentation links, image descriptions, and settings coverage.
- Fixed the Mocha import so the integration tests can run inside the VS Code extension host.

## 0.2.2

- Merged the notes previously labeled 0.1.4 into the 0.2.0 changelog entry. Extension behavior stayed the same.

## 0.2.1

- Removed the README question about changing the Dock sidebar title size. Extension behavior stayed the same.

## 0.2.0

### Project discovery

- **Find My Projects** now searches near saved projects, in Dock workspace locations, under Documents, and in the home folder. It can find projects nested inside other projects.
- Results distinguish new projects, projects already in Dock, and locations Dock could not scan. Dock explains skipped locations and reports incomplete scans.
- Dock compares resolved paths to avoid duplicates from symbolic links, renamed entries, trailing slashes, and path casing on Windows and macOS. A lone `.gitignore` no longer identifies a project.

### Git checks and notifications

- Replaced the blanket warning about missing `.gitignore` files with checks for specific risks in Git repositories. Dock asks Git about tracked files and ignore rules, including global rules, nested files, and exceptions.
- Distinguished sensitive files already tracked by Git from files that Git could add. Added checks for likely secrets in example files and for dependency, cache, and build directories that Git would include.
- Grouped findings by severity. Depending on the finding, you can view details, dismiss it, or apply a suggested fix. Reports identify credential types and setting names without displaying secret values.
- Suggested ignore fixes preserve line endings and ask Git to verify the result. For tracked files, Dock prepares a command for review and leaves execution to you. Dock never rewrites Git history.

### Sidebar and file creation

- Moved **Refresh** beside the bell. It shows progress, prevents overlapping scans, and reports failures.
- Added **Create New File** and **Create New Folder** beside Refresh. These buttons use a configurable workspace location, initially `Documents/Dock`. Creating from a project or folder uses that folder instead.
- Added a destination preview, name validation, extension prompts, and protection against overwriting existing items. Files and folders created in the Dock location appear in the library automatically.
- Added pinning for individual files. Pinned files appear alongside pinned projects. **Remove from Dock** remains in the context menu.

### Getting started

- Made the tour open once for new and existing users.
- Updated the Dock logo, Marketplace copy, README badges, screenshots, and demo GIF.

## Earlier history

The original changelog labeled the following changes 1.2.0, 1.1.1, and 1.1.0. Those labels have no matching Git tags in this repository.

### Sidebar and notifications

- Introduced a flat project list, pinned projects, folder status dots, and shortcuts for creating files and folders.
- Replaced separate problem lists with a notification bell. Findings can include file and line locations, suggested fixes, and dismissal actions. The list also shows projects that passed their checks.
- Added individual files, cloning from a Git URL, **Free Up Space**, **Stop Project**, **Show Dock Log**, and **Report a Problem**.

### Project management

- Introduced the native sidebar, notes, project sets, **Start Project**, **Open on Web**, **Find My Projects**, and import from Project Manager.
- Added **Check for Secrets** and **Speed Up VS Code**.

## 0.1.2

- First public release, according to the original changelog.
