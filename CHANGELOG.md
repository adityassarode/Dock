# Changelog

## Unreleased

### Added

- **My API Keys** saves variable names and values in VS Code SecretStorage. Values stay masked in the sidebar. Copy one key or a selection as `NAME=value` lines for a local `.env` file.
- **My Requirements** saves individual package lines across projects. Copy a selection in sidebar order with version constraints intact.
- Both lists support editing, deletion with confirmation, and **Ctrl+C** (**⌘C** on macOS). They leave project files and installed packages unchanged.

### Changed

- Renamed the saved library **Projects** to distinguish it from **Open Folders**. The primary workspace folder has a gold star.
- Updated the getting started tour, Marketplace description, README, and user guide with dark-theme examples and instructions for copying personal entries.

### Fixed

- Fixed the integration test runner’s Mocha import so tests run in the VS Code extension host.

## 0.2.2

- Consolidated the project discovery, Git checks, and file creation notes under 0.2.0. This was a documentation-only release.

## 0.2.1

- Removed an obsolete README question about the sidebar title size. This was a documentation-only release.

## 0.2.0

### Project discovery

- Expanded **Find My Projects** to search near saved projects, in Dock workspace locations, under Documents, and in the home folder. Nested projects appear in the results.
- Separated new repositories from saved projects and inaccessible locations. Incomplete scans now explain where they stopped.
- Fixed duplicate results for symbolic links, renamed entries, and equivalent paths. A lone `.gitignore` file no longer identifies a project.

### Git checks

- Replaced generic missing-`.gitignore` warnings with checks against Git’s actual tracking and ignore rules, including global rules, nested files, and exceptions.
- Distinguished tracked credentials from unignored files that could enter a future commit. Added checks for likely secrets in example files and for dependency, cache, and build folders.
- Grouped findings by severity. Suggested ignore fixes preserve line endings and ask Git to verify the result. Commands to untrack files require manual review and execution.

### Sidebar and file creation

- Added pinning for individual files alongside pinned projects.
- Added file and folder creation from the toolbar, with a configurable default location, destination previews, name validation, and overwrite protection. Creating from a folder’s context menu uses that folder.
- Moved **Refresh** beside the bell, added progress and error reporting, and prevented overlapping scans.
- Updated the logo and getting started tour. The tour opens once for new and existing users.

### Other features available in this release

- Organize the library with groups and pins, search project notes, open sets of projects together, and import from Project Manager.
- Save individual files, clone a repository from a Git URL, and open a project on the web.
- Run saved terminal commands with **Start Project** and close those terminals with **Stop Project**.
- Review rebuildable folders with **Free Up Space**, configure exclusions with **Speed Up VS Code**, and collect diagnostic information with **Show Dock Log** and **Report a Problem**.

## 0.1.2

- First public release.
