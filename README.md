<div align="center">

<img src="media/icon.png" width="104" alt="Dock logo" />

# Dock

**A project manager for VS Code. Browse other repositories without closing your workspace.**

[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=adityassarode.dock) · [User guide](docs/guide.md)

</div>

Open an API route beside your frontend code, launch both projects as a set, or copy the keys and dependencies you need for a new service. To switch projects, press **Ctrl+Alt+O** (**⌘⌥O** on macOS) and search by name or note.

![Dock in VS Code showing how to add projects, check notifications, and find repositories.](images/demo.gif)

[Add projects](#add-your-first-project) · [Git checks](#review-git-notifications) · [Workspaces](#open-related-projects-together) · [Keys and packages](#reuse-api-keys-and-requirements) · [Terminals](#run-project-commands) · [Disk space](#free-up-disk-space)

## Browse files across repositories

Expand a project and select a file. Here, `routes.py` from Atlas API opens beside `search.ts` from Orbit Web. Both tabs stay in the same window.

![Atlas API expanded in Projects, with its Python route open beside the frontend tab.](images/browse.png)

## Add your first project

Select **Dock** in the Activity Bar, then **Add a folder**. Use **+** beside **Projects** to add another folder, save an individual file, or clone a Git repository. You can also right-click a file or folder in Explorer and choose **Add to Dock**.

![The Add your projects and files page in Dock’s VS Code walkthrough, with Add to Dock and Find My Projects actions.](images/add-projects.png)

### Start a new project

Choose **+ → New Project…**, enter a name, and choose a parent folder. Start empty or pick a Node.js or Python starter. Dock lists the files it will create before you choose.

<img src="images/templates.png" width="650" alt="New Project offers an empty folder, a Node.js starter, or a Python starter with requirements.txt and .env.example." />

## Find repositories on your computer

Choose **+ → Find My Projects…** to review discovered projects. Each result shows its path and the file that identified it. Check the repositories you want. In this example, **Add 2 selected** saves both Python projects. Use **Scan another folder…** for a directory outside the usual locations.

![Find Projects shows two Python projects selected for import, one unchecked Node.js project, and expandable scan details.](images/find-projects.png)

## Review Git notifications

Open the **bell** beside Projects to see what needs attention across repositories. The list groups findings by priority. Select a finding to go to its source. Where available, use the wrench to apply a suggested fix, the information icon for details, or the × to dismiss it.

<img src="images/notifications.png" width="680" alt="Dock notifications show a sample key in code, an unignored .env file with three actions, an unignored dependency folder, and uncommitted changes." />

Right-click a local project and choose **Check for Secrets** to scan for likely credentials and large files. An ignore rule cannot remove a tracked secret from Git history. Rotate any exposed credential with its provider.

### Open the repository on the web

Choose **Open on Web…** on a project with a Git remote. For a GitHub repository, you can jump directly to pull requests, issues, or Actions.

<img src="images/open-web.png" width="650" alt="Open on Web lists the repository, pull requests, issues, and builds for an example GitHub remote." />

## Find a project by its note

Right-click a project and choose **Set Note…**. Write a next step such as *Check pagination on the search endpoint*. Press **Ctrl+Alt+O** (**⌘⌥O** on macOS) and type `pagination`. Press **Enter** to switch, or use the buttons to open a new window, start a terminal, or add the project to the current workspace.

<img src="images/switcher.png" width="650" alt="Searching for pagination in Switch Project matches the saved note on Atlas API." />

## Open related projects together

**Open Folders** shows the folders in the current VS Code window when it contains more than one. The star marks the first folder in the workspace.

<img src="images/open-folders.png" width="360" alt="Open Folders with Orbit Web marked Primary, followed by Team docs and Atlas API." />

To reopen the same combination later, run **Dock: Create Set…** from the Command Palette. Select your projects and name the set. Run **Dock: Open Set…** to bring them back in one window.

<img src="images/groups-and-sets.png" width="390" alt="The Research group contains three projects. The expanded Local stack set contains Orbit Web and Atlas API." />

**Groups** organize the list. **Sets** open projects together. Right-click a project to **Move to Group…** or **Pin to Top**. You can pin individual files too.

## Reuse API keys and requirements

Both lists follow you across projects. Choose **+** to add an entry, the pencil to edit it, or right-click to delete it.

- **Add several** by copying a block of lines and clicking the clipboard button beside the list title. Review the checked entries and press **Enter**. Dock skips duplicates and keeps existing values.
- **Copy one** with the icon on its row.
- **Copy any combination** by holding **Ctrl** (**⌘** on macOS) and clicking individual rows, then clicking the copy button beside the list title. You can also right-click and choose which entries to copy using checkboxes.
- **Copy all** by right-clicking a row and choosing **Copy All API Keys** or **Copy All Requirements**.

Dock copies in sidebar order. Here, only the first, fifth and sixth keys will be copied.

<img src="images/choose-keys.png" width="600" alt="Choose API Keys to Copy with GOOGLE_API_KEY, GROQ_API_KEY and HF_TOKEN checked and all values hidden." />

### My API Keys

Enter a variable name such as `GOOGLE_API_KEY` and its value, or paste several `NAME=value` lines. Spaces around `=` are optional. Dock stores both in VS Code SecretStorage and masks the value in the sidebar. Copying the selection puts one `NAME=value` line per key on your clipboard, ready to paste into a local `.env` file.

<img src="images/my-api-keys.png" width="360" alt="My API Keys with GOOGLE_API_KEY and OPENAI_API_KEY selected together. All three values are masked." />

### My Requirements

Save a package name or paste a block from `requirements.txt`. Dock treats `fastapi == 0.115.0` and `fastapi==0.115.0` as the same entry and copies the compact form.

<img src="images/my-requirements.png" width="360" alt="My Requirements with fastapi==0.115.0 and langgraph selected for copying." />

You control where to paste. Dock leaves project files and installed packages unchanged. Clipboard history can retain copied secrets. Deleting a key from Dock leaves it active with its provider.

## Run project commands

Right-click a project and choose **Edit Commands…**. Mark the development server **Run on Start Project** and leave tests and linting available on demand. Each startup command gets its own terminal.

<img src="images/commands.png" width="650" alt="Atlas API commands with the development server marked for startup and separate test and lint commands." />

Choose **Start Project** to launch the selected commands, **Run Command…** to run just one, or **Stop Project** to close the terminals Dock started.

### Choose a Python environment

Use **Set Python Environment…** to choose what Dock activates when it opens a terminal for that project.

<img src="images/python-environment.png" width="650" alt="The Python environment picker offers automatic detection, a virtual environment folder, Conda, Pixi, Poetry, and no environment." />

## Create files and folders

Right-click a project or a nested folder and choose **Create New File** or **Create New Folder**. Type `docs/search.md` to create the file and any missing folders in one step. Check the destination under the input before pressing **Enter**.

<img src="images/new-file.png" width="650" alt="The New File prompt confirms that docs/search.md will be created inside Atlas API." />

The same commands in **Project Actions** (the sliders beside **Projects**) use your default Dock location, initially `Documents/Dock`. Change it with **Manage Workspace Locations…**.

<img src="images/locations.png" width="650" alt="Dock workspace locations showing the recommended default and actions to add or change locations." />

## Free up disk space

Run **Free Up Space…** to compare folders you can rebuild across projects. Filter by `node_modules` to narrow the list. Older projects can be preselected, so review every checkmark before continuing. **Delete Forever** is permanent.

<img src="images/cleanup.png" width="650" alt="Two node_modules folders listed by size, with only Playground selected for cleanup." />

### Reduce file watching and search

To keep large folders on disk and exclude them from search and file watching, right-click a workspace project and choose **Speed Up VS Code…**. Dock saves your selection in the project’s `.vscode/settings.json`.

<img src="images/exclusions.png" width="510" alt="The models and datasets directories are selected for exclusion. The virtual environment remains searchable." />

## More project actions

Use the **…** beside **Dock** to show or hide sidebar sections.

Open **Project Actions** (the sliders beside **Projects**) to watch a folder for new projects, import a Project Manager library, export your saved projects, restore hidden notifications, or open the Dock log.

<img src="images/actions-menu.png" width="650" alt="The Projects toolbar and Project Actions menu with discovery, workspace, import, export, and support commands." />

For controls specific to a selection, right-click a [project](images/project-actions.png), [file](images/file-actions.png), [set](images/set-actions.png), or [open folder](images/workspace-actions.png).

## Installation and privacy

Dock requires VS Code 1.88 or later. To install from Quick Open, press **Ctrl+P** (**⌘P** on macOS), enter `ext install adityassarode.dock`, and press **Enter**.

Dock sends no usage telemetry. Project exports include paths, notes, and saved commands. Both personal lists stay out of exports. Review staged changes before committing, even after running **Dock: Check for Secrets**.

[Settings and shortcuts](docs/guide.md#shortcuts-and-settings) · [Troubleshooting](docs/guide.md#troubleshooting) · [Report an issue](https://github.com/adityassarode/Dock/issues) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
