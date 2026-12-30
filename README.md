<div align="center">

<img src="media/icon.png" width="104" alt="Dock logo" />

# Dock

**Browse, switch and run projects from one VS Code sidebar.**

[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=adityassarode.dock) · [Illustrated guide](docs/guide.md) · [Keyboard shortcuts](docs/guide.md#shortcuts-and-settings)

</div>

Open an API route beside your frontend code without switching workspaces. Save the two projects as a set to start both servers together. To jump to another repository, press **Ctrl+Alt+O** (**⌘⌥O** on macOS) and search by name or note.

![Dock demo showing how to add projects, check notifications and find repositories.](images/demo.gif)

| What do you want to do? | Start here |
| --- | --- |
| Build a project library | [Add a project](#add-your-first-project) · [Find repositories](#find-repositories-on-your-computer) · [Switch by note](#find-a-project-by-its-note) |
| Pick up a task | [Resume a project](#resume-where-you-stopped) · [Prepare a handoff](#prepare-an-ai-handoff) · [Review Git alerts](#review-git-notifications) |
| Run a stack | [Open a set](#open-related-projects-together) · [Run commands](#run-project-commands) · [Check services](#check-service-health) |
| Work with AI tools | [Follow terminal agents](#follow-agent-sessions) · [Compare evaluations](#compare-evaluation-reports) |
| Reuse local settings | [API keys](#my-api-keys) · [Requirements](#my-requirements) · [Python environments](#choose-a-python-environment) |
| Manage files | [Create files](#create-files-and-folders) · [Free disk space](#free-up-disk-space) · [Import or export projects](#more-project-actions) |

## Browse files across repositories

Expand a project and select a file. Here, `routes.py` from Atlas API opens beside `search.ts` from Orbit Web. Both tabs stay in the same window.

![Atlas API expanded in Projects, with its Python route open beside the frontend tab.](images/browse.png)

### Read the Projects toolbar

Hover over **Projects** to add a project, review notifications, switch projects or open **Project Actions**. The **…** beside **Dock** controls which sidebar sections are visible.

<img src="images/projects-toolbar.png" width="350" alt="Projects toolbar with Add, Notifications, Switch Project and Project Actions above the pinned API and web projects." />

## Add your first project

1. Select **Dock** in the Activity Bar and choose **Add a folder**.
2. Pick a repository. Expand it in **Projects** to browse files, or press **Shift+Enter** on the project to open it in this window.

![The Dock walkthrough offers Add to Dock and Find My Projects.](images/add-projects.png)

Use **+** beside **Projects** to save another folder, add a single file, clone a Git repository or create a project. Open workspace folders appear here if they’re missing from your library. In Explorer, right-click a file or folder and choose **Add to Dock**.

<img src="images/add-menu.png" width="602" alt="Add to Dock with folder, file, discovery, Git URL and new project choices." />

### Start a new project

Choose **+ → New Project…**, enter a name, and choose a parent folder. Start empty or pick a Node.js or Python starter. Dock lists the files it will create before you choose.

<img src="images/templates.png" width="650" alt="New Project offers an empty folder, a Node.js starter, or a Python starter with requirements.txt and .env.example." />

## Find repositories on your computer

Choose **+ → Find My Projects…**. Search by name, path or marker file such as `pyproject.toml`. Filter by project type or sort by folder. Use **Scan another folder…** to look in a different directory.

![Find Projects with two Python projects selected and a Node.js project left unchecked.](images/find-projects.png)

Nothing starts selected. **Review selection** brings together choices across filters. In this example, **Add 2 selected** saves both Python projects. [See the review and scan locations](docs/guide.md#review-a-scan).

## Resume where you stopped

With a project file open, run **Dock: Pause Project…** and write the next step. Dock saves the file, line and available Git revision for the branch. Save your edits separately.

<img src="images/pause.png" width="602" alt="Pause Orbit Web records a next step at line 11 of src/search.ts." />

Choose **Project Actions → Open Dock Overview** and select `@paused`. **Resume** reopens the saved location. **View changes** compares the saved commit with HEAD and lists the current working tree in a trusted local repository. [See a changes report](docs/guide.md#pause-and-resume).

![Overview filtered to paused projects with Orbit Web ready to resume at src/search.ts line 11.](images/overview.png)

### Prepare an AI handoff

Choose **AI handoff** in Overview to open an editable Markdown draft. Review the next step, Git revision and relative file references before sharing. Dock leaves out file contents and sends nothing to an AI service.

<img src="images/ai-handoff.png" width="696" alt="Orbit Web handoff draft with the next step, main branch, revision and a reference to src/search.ts." />

## Review Git notifications

Choose the **bell** beside Projects to open **Dock Notifications**. Search by filename or filter by project and priority. Expand an alert to read the full explanation, or choose **Open file** to jump to the affected line. **Review fix** shows the proposed `.gitignore` rules before you apply them. Dismiss an alert with **×** and restore it later under **Hidden**.

![Dock Notifications shows five alerts grouped by priority, including an unignored .env file, a sample key, generated folders, a model file and uncommitted changes.](images/notifications.png)

Right-click a local project and choose **Project Checks → Check for Secrets** to scan for likely credentials and large files. An ignore rule cannot remove a tracked secret from Git history. Rotate any exposed credential with its provider.

![Review fix shows the ignore rules Dock proposes for an environment file before you apply them.](images/notification-review.png)

[How to restore a hidden notification](docs/guide.md#git-checks-and-privacy)

### Open the repository on the web

Choose **Open on Web…** on a project with a Git remote. For a GitHub repository, you can jump directly to pull requests, issues, or Actions.

<img src="images/open-web.png" width="650" alt="Open on Web lists the repository, pull requests, issues, and builds for an example GitHub remote." />

## Find a project by its note

Right-click a project and choose **Set Note…**. Write a next step such as *Check pagination on the search endpoint*. Press **Ctrl+Alt+O** (**⌘⌥O** on macOS) and type `pagination`. Press **Enter** to switch, or use the buttons to open a new window, start a terminal, or add the project to the current workspace.

<img src="images/switcher.png" width="650" alt="Searching for pagination in Switch Project matches the saved note on Atlas API." />

Combine words with `@paused`, `@dirty`, `@unpushed`, `@missing` or `@terminal`. For example, `@paused search` finds paused projects matching “search”. Choose the history icon to resume at the saved line.

## Open related projects together

**Open Folders** shows the folders in the current VS Code window when it contains more than one. The star marks the first folder in the workspace.

<img src="images/open-folders.png" width="360" alt="Open Folders with Orbit Web marked Primary, followed by Team docs and Atlas API." />

To reopen the same combination later, run **Dock: Create Set…** from the Command Palette. Select your projects and name the set. Run **Dock: Open Set…** to bring them back in one window.

<img src="images/groups-and-sets.png" width="390" alt="The Research group contains three projects. The expanded Local stack set contains Orbit Web and Atlas API." />

**Groups** organize the list. **Sets** open projects together. Right-click a project to **Organize → Move to Group…** or **Pin to Top**. You can pin individual files too.

### Start a local stack

Mark each project’s [startup commands](#run-project-commands), then right-click the set and choose **Start Set…**. Check the folders and commands before confirming. Entries with a port conflict start unchecked. Dock runs the selected commands in separate terminals.

<img src="images/start-set.png" width="602" alt="Reviewing npm run dev for Orbit Web and the Uvicorn development server for Atlas API before launch." />

### Check service health

Run **Dock: Ports and Terminals…** to [inspect listening TCP ports and jump to a terminal](docs/guide.md#start-services). Under **Service health**, choose **Configure…** and enter endpoints such as `3000/health, 8000/ready`. **Check now** sends HTTP requests to the extension host’s loopback address in a trusted workspace.

![Service health shows a successful HTTP 200 check and a failed HTTP 503 readiness check with response times.](images/services.png)

## Follow agent sessions

Open **Dock: Agent Sessions** to see supported Codex, Claude, Gemini, Copilot, OpenCode and Aider commands started in integrated terminals after Dock activates. Choose **Terminal** to return to a session. Tracking requires a trusted workspace and shell integration. Prompts and output stay out of the list.

![Two simulated terminal sessions show Claude running in Atlas API and Codex running in Orbit Web.](images/agent-sessions.png)

## Compare evaluation reports

Run **Dock: Evaluations → Compare reports…** and select two local JSON reports, baseline first. Dock matches cases by ID. Select **Regression** to find cases that used to pass, or compare recoveries, latency and cost. [See the JSON format](docs/guide.md#compare-evaluation-reports).

![Four sample evaluation cases show one regression and two recoveries with per-case latency and cost.](images/evaluations.png)

## Reuse API keys and requirements

Both lists follow you across projects in your VS Code profile. Choose **+** to add an entry, the pencil to edit it, or right-click to delete it.

- **Add several** by copying a block of lines and clicking the clipboard button beside the list title. Review the checked entries and press **Enter**. Dock skips duplicates and keeps existing values.
- **Copy one** with the icon on its row.
- **Copy any combination** by holding **Ctrl** (**⌘** on macOS) and clicking individual rows, then clicking the copy button beside the list title. You can also right-click and choose which entries to copy using checkboxes.
- **Copy all** by right-clicking a row and choosing **Copy All API Keys** or **Copy All Requirements**.

Dock copies in sidebar order. [See the paste previews and copy menus](docs/guide.md#copy-personal-entries).

### My API Keys

Enter a variable name such as `GOOGLE_API_KEY` and its value, or paste several `NAME=value` lines. Spaces around `=` are optional. Dock stores both in VS Code SecretStorage and masks the value in the sidebar. Copying the selection puts one `NAME=value` line per key on your clipboard, ready to paste into a local `.env` file.

<img src="images/my-api-keys.png" width="360" alt="My API Keys with GOOGLE_API_KEY and OPENAI_API_KEY selected together. All three values are masked." />

For a longer list, right-click a key and select **Choose API Keys to Copy…**. Here, pressing **Enter** copies only the first, fifth and sixth keys.

<img src="images/choose-keys.png" width="600" alt="Choose API Keys to Copy with GOOGLE_API_KEY, GROQ_API_KEY and HF_TOKEN checked and all values hidden." />

### My Requirements

Save a package name or paste a block from `requirements.txt`. Dock treats `fastapi == 0.115.0` and `fastapi==0.115.0` as the same entry and copies the compact form.

<img src="images/my-requirements.png" width="360" alt="My Requirements with the first and fourth rows selected for copying." />

Select just the packages you need. Here, the first and fourth entries produce two lines ready to paste into `requirements.txt`.

<img src="images/choose-requirements.png" width="602" alt="Choose Requirements to Copy with fastapi and uvicorn selected and two middle rows unchecked." />

```text
fastapi==0.115.0
uvicorn[standard]
```

You control where to paste. Dock leaves project files and installed packages unchanged. Clipboard history can retain copied secrets. Deleting a key from Dock leaves it active with its provider.

## Run project commands

In a trusted workspace, right-click a project and choose **Run and Configure → Edit Commands…**. Press **Enter** on a saved command to edit it. Mark the development server **Run on Start Project** and leave tests and linting available on demand. Each startup command gets its own terminal.

<img src="images/commands.png" width="650" alt="Atlas API commands with the development server marked for startup and separate test and lint commands." />

Choose **Start Project** to launch the selected commands, **Run Command…** to run just one, or **Stop Project** to close the terminals Dock started.

### Choose a Python environment

Use **Set Python Environment…** to choose what Dock activates when it opens a terminal for that project.

<img src="images/python-environment.png" width="650" alt="The Python environment picker offers automatic detection, a virtual environment folder, Conda, Pixi, Poetry, and no environment." />

## Create files and folders

Right-click a project or a nested folder and choose **Create New File** or **Create New Folder**. Type `docs/search.md` to create the file and any missing folders in one step. Check the destination under the input before pressing **Enter**.

<img src="images/new-file.png" width="650" alt="The New File prompt confirms that docs/search.md will be created inside Atlas API." />

To create a file outside a project, run **Dock: Create New File** from the Command Palette. The first time, confirm `Documents/Dock` or choose a different folder. Use **Manage Workspace Locations…** to change it later.

<img src="images/locations.png" width="650" alt="Dock workspace locations showing the recommended default and actions to add or change locations." />

## Free up disk space

Run **Free Up Space…** to compare folders you can rebuild across projects. Filter by `node_modules` to narrow the list. Older projects can be preselected, so review every checkmark before continuing. **Delete Forever** requires a second confirmation and permanently removes the selected folders.

<img src="images/cleanup.png" width="650" alt="Two node_modules folders listed by size, with only Playground selected for cleanup." />

### Reduce file watching and search

To keep large folders on disk and exclude them from search and file watching, right-click a workspace project and choose **Project Checks → Speed Up VS Code…**. Dock saves your selection in the project’s `.vscode/settings.json`.

<img src="images/exclusions.png" width="510" alt="The models and datasets directories are selected for exclusion. The virtual environment remains searchable." />

## More project actions

Open **Project Actions** (the sliders beside **Projects**) to watch a folder for new projects or import a Project Manager library. **Manage Library** lets you export or import projects, free up disk space and restore hidden alerts. **Help and Feedback** includes the tour, log, and issue reporter.

<img src="images/actions-menu.png" width="650" alt="The Projects toolbar and Project Actions menu with discovery, workspace, import, export, and support commands." />

[Sidebar controls](docs/guide.md#read-the-sidebar) · [Set actions](docs/guide.md#manage-project-sets) · [File actions](docs/guide.md#files-and-disk-space) · [Export and import](docs/guide.md#move-your-library)

## Installation and privacy

Dock requires VS Code 1.88 or later. To install from Quick Open, press **Ctrl+P** (**⌘P** on macOS), enter `ext install adityassarode.dock`, and press **Enter**.

Dock sends no usage telemetry. Project exports include paths, notes, and saved commands. Both personal lists stay out of exports. Review staged changes before committing, even after running **Dock: Check for Secrets**.

[Settings and shortcuts](docs/guide.md#shortcuts-and-settings) · [Troubleshooting](docs/guide.md#troubleshooting) · [Report an issue](https://github.com/adityassarode/Dock/issues) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
