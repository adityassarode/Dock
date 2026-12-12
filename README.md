<div align="center">

<img src="https://raw.githubusercontent.com/adityassarode/Dock/HEAD/media/icon.png" width="128" alt="Dock logo" />

# Dock

**Fast project management and switching for Visual Studio Code.**

[![VS Code 1.88+](https://img.shields.io/badge/VS%20Code-1.88%2B-007acc)](https://marketplace.visualstudio.com/items?itemName=adityassarode.dock)
[![Runs on your computer](https://img.shields.io/badge/privacy-runs%20on%20your%20computer-22c55e)](#your-privacy)
[![MIT License](https://img.shields.io/badge/license-MIT-5b86f5)](https://github.com/adityassarode/Dock/blob/HEAD/LICENSE)

</div>

Dock brings all your projects into a single VS Code sidebar. Switch between them with one shortcut, browse files without changing windows, and catch risks such as exposed secrets or unsaved work early. It works with any language or framework.

![Demo: adding projects and files, notifications, finding projects and the tour](https://raw.githubusercontent.com/adityassarode/Dock/HEAD/images/demo.gif)

![Project files in the Dock sidebar beside the getting started tour](https://raw.githubusercontent.com/adityassarode/Dock/HEAD/images/tree.png)

## Why Dock

- **Instant switching.** Press `Ctrl+Alt+O`, type a few characters and press Enter.
- **Non-disruptive browsing.** Selecting a project shows its files without closing or replacing your window.
- **Project health alerts.** Detects hard-coded keys, `.env` files that Git would commit and unsaved work, with actions to resolve them.
- **Private by design.** Dock runs locally and collects no data.

## Get started

1. Click the **Dock** icon in the left bar.
2. Click **+** and choose a folder. Or choose **Find My Projects** and let Dock look for them.
3. Click your project. It opens up and shows its files.

Coming from the **Project Manager** extension? Click `...` in Dock and choose **Import from Project Manager**.

![First launch: an empty Dock with the getting started tour](https://raw.githubusercontent.com/adityassarode/Dock/HEAD/images/welcome.png)

## Features

The buttons at the top of Dock, left to right: **+** (add), the **bell**, **Refresh**, **Create New File**, **Create New Folder**, **Switch**, then the `...` menu.

### Your projects, like the Explorer

Your projects sit right in the list, with their files inside. Click one to open it up. Click a file to open it. Drag a file onto a folder to move it.

Hover over a project for three small buttons: **New File**, **New Folder** and **Pin**. Hover over a file you added to Dock and click the **pin** to keep it at the top of the list. Right-click for everything else, including **Remove from Dock**.

### New files and folders

Click **Create New File** or **Create New Folder** at the top of Dock.

- Dock says where the item will be made, for example *In Agentic AI / src*. The folder button next to the name lets you pick another place.
- The **Create New File** and **Create New Folder** buttons at the top create in your **Dock workspace location**, which is `Documents/Dock` unless you choose another one. The first time, Dock explains this and asks you to confirm or pick another folder. Whatever is selected in the list does not matter. The new item appears in Dock right away. Your existing projects stay where they are.
- To create inside a project or a folder instead, right-click it and choose the same command, or use the small buttons that show when you hover over a project.
- Type `docs/notes.md` to make the folder and the file together. Leave the extension off and Dock asks which type of file you want.
- Dock never replaces a file. If the name is taken (upper and lower case count as the same), it tells you.
- Change or add locations any time with **Dock: Manage Workspace Locations**.

### Add a project, or just one file

Click **+** for a menu: add a folder, add a single file, find your projects, clone from a Git link, or start a new project.

**Find My Projects** looks next to the projects you already have, in your Dock folders, and in common places such as `Documents`. It shows three lists: **new projects** you can add, **already in Dock**, and **places it could not look at**, each with the real reason (for example, permission denied). It finds projects inside other projects too, and it tells you when a scan was cut short, so "nothing new" always means what it says.
You can also right-click any folder or file in the normal Explorer and choose **Add to Dock**.

### The bell

Click the bell at the top. It turns into a bell with a dot when there is something to read.

The list tells you in plain words what is wrong, and where:

- *Sensitive file is saved in git.* Your `.env` is already tracked, so your keys are in your history. **Critical.**
- *Sensitive file is not ignored.* The next commit would upload it. **High.**
- *Dependency folders are not ignored.* `node_modules`, a virtual environment or `__pycache__` would be saved in git. **Medium.**
- *A Groq API key is written in code.* It shows the file and the line.
- *Changes not saved in git*, *2 commits not pushed*, or *a folder cannot be found*.

Each problem has three buttons: **Fix automatically** (it only adds lines to a `.gitignore`, then asks git whether it worked), **View details** (project, file, severity, what is wrong, what to do, step by step), and **Dismiss**.

Dock asks git itself, so global ignore rules, nested `.gitignore` files and exceptions all count. It only warns about things that are really true: a project that is not a Git repository, or a repository with nothing worth ignoring, gets no warning. A missing `.gitignore` is not a problem on its own. Dock never shows a secret's value, and it never changes Git history. To stop tracking a file it only types the command in a terminal for you to read and run.

A **Checked and fine** part tells you what is good, so you know Dock really looked.

![Dock notifications grouped by priority](https://raw.githubusercontent.com/adityassarode/Dock/HEAD/images/bell.jpg)

### Switch in one keystroke

Press `Ctrl+Alt+O` (`Cmd+Alt+O` on Mac). Your last project is at the top, so one Enter takes you back to it. Each project shows its git branch and your note.

### Leave a note, start your day

Right-click a project and choose **Set Note** to write where you stopped. Choose **Start Project** to run your daily commands, each in its own terminal. Dock suggests commands from files like `package.json`, `Makefile` and `docker-compose.yml`. **Stop Project** closes them again.

### Free up space

Old projects keep big folders like `node_modules`. Choose **Free Up Space** and Dock shows the ones you can rebuild, biggest first. Projects you have not opened for 60 days are already ticked. Your own files are never touched.

### Open projects together

A **Set** opens several projects in one window, for example a website, its API and its tools.

![The Dock ... menu with project and workspace actions](https://raw.githubusercontent.com/adityassarode/Dock/HEAD/images/menu.jpg)

## Commands

Open the Command Palette (`Ctrl+Shift+P`) and type **Dock**.

| Command | What it does |
| --- | --- |
| Add to Dock… | Add a folder, a file, or a cloned repository |
| Show Notifications | Open the bell list |
| Switch Project… | Pick a project (`Ctrl+Alt+O`) |
| Find My Projects… | Look for projects and see what is new, already added, or could not be scanned |
| Create New File / Create New Folder | Make one in a project, a folder, or your Dock workspace location |
| Manage Workspace Locations… | Choose where new files and folders go |
| Refresh | Read your projects again |
| Add from Git URL… | Clone a repository and add it |
| Check for Secrets | Look for keys in code and very large files |
| Free Up Space… | Remove folders you can rebuild |
| Start Project / Stop Project | Run or close your daily commands |
| Open Terminal Here | A terminal in that folder, with your Python environment on |
| Create Set… / Open Set… | Open several projects together |
| Speed Up VS Code… | Skip big folders in search and file watching |
| Export Projects… / Import Projects… | Move your list to another computer |
| Report a Problem | Copy the details and open a bug report |

## Settings

Open Settings and search for **Dock**.

| Setting | What it does | Default |
| --- | --- | --- |
| `dock.clickBehavior` | A click shows files, opens in this window, or opens a new window | Show files |
| `dock.sortBy` | `manual`, `recent` or `name` | `manual` |
| `dock.watchedRoots` | Folders where your projects live | none |
| `dock.autoDiscover` | Add new projects from watched folders | on |
| `dock.attention.enabled` | Let the bell check your projects | on |
| `dock.safety.autoCheck` | Look for keys in the project you open | on |
| `dock.safety.showInProblemsPanel` | Also show findings in the Problems panel | on |
| `dock.cleanup.daysUnused` | In Free Up Space, tick projects not opened for this long | 60 |
| `dock.terminal.activateEnvironment` | Turn on the Python environment in Dock terminals | on |
| `dock.files.hide` | Names to hide inside projects | `.git`, `node_modules` and more |
| `dock.showStatusBar` | Show the current project at the bottom | on |
| `dock.scanDepth` | How many folder levels Find My Projects looks into | 3 |
| `dock.storage.defaultLocation` | Where the Create New File and Create New Folder buttons put new items | `Documents/Dock` |
| `dock.storage.additionalLocations` | Other places offered for new files and folders | none |

## Your privacy

Dock works only on your computer. It collects no data and makes no network calls. It runs `git` on your computer to read the branch and status. A link opens in your browser only when you click **Open on Web**.

Dock changes your files only when you ask: creating, moving or renaming a file, a fix from the bell (it only adds lines to a `.gitignore`), **Speed Up VS Code**, or **Free Up Space**.


## Questions

**Does it work with my language?** Yes. Dock works with any folder.

**Will a click close my window?** No. A click only shows the files.

**What if I removed something by mistake?** Click **Undo** in the message. Your files are never deleted when you remove something from Dock.

**Does it work over SSH, WSL and Dev Containers?** You can add and open remote projects. The bell, git status and secret check work on local folders only.

**Is my old list safe?** Yes. Dock moves it over by itself.

**Can I right-click the empty space under the list?** VS Code does not give extensions a menu for the blank area under a list. Use the **Create New File** and **Create New Folder** buttons at the top of Dock instead, or right-click a project or folder. Right-clicking the thin blank row at the very top works too.

**Can the "Dock" title above the list be bigger?** No. VS Code draws that title, and extensions are not allowed to change its size. Dock shows your project count next to it instead.

## Help

Found a bug or have an idea? Please [open an issue](https://github.com/adityassarode/Dock/issues). You can also choose **Dock: Report a Problem** in the Command Palette. It copies the details for you.

If Dock saves you time, a review on the Marketplace helps other people find it.

[MIT License](LICENSE) · Made by [Aditya Sarode](https://github.com/adityassarode)
