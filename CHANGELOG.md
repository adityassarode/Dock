# Changelog

## 0.2.2

- Cleaned up the changelog.

## 0.2.1

- Removed an unnecessary question from the README.

## 0.2.0

- The getting started tour now opens once for new and existing users.
- Clearer, more professional descriptions.
- New screenshots and a demo GIF.


**Find My Projects finds your projects**
- It used to look in a short, fixed list of folders and say "All the projects Dock found are already added", even when other projects existed elsewhere. It now also looks next to the projects you already have, in your Dock folders, in `Documents` and in your home folder, and finds projects inside other projects.
- It shows three lists: new projects, already in Dock, and places it could not scan, with the real reason for each. It says when a scan was cut short, so "nothing new" can be trusted.
- Projects are compared by their real location, so a trailing slash, `..`, a shortcut (symbolic link), upper and lower case on Windows and macOS, or a different name in Dock no longer hides a project or adds it twice.
- A folder with only a `.gitignore` is no longer treated as a project.

**Git checks that are true**
- "No .gitignore file" is gone. A repository with nothing worth ignoring gets no warning, and a project that is not a Git repository gets none either.
- Dock asks git itself (`check-ignore`, `ls-files`), so global ignore rules, nested `.gitignore` files and exceptions (`!.env.example`) are honoured. Projects inside a larger repository are checked correctly.
- New checks: a `.env`, private key or credentials file that is **already tracked** (Critical), **not ignored** (High or Medium), or an example file that contains real-looking keys. Dependency, cache and build folders that would be saved. Folders that ignore themselves, like a Python 3.13 virtual environment, are not reported.
- Problems are grouped by severity. Each has **Fix automatically**, **View details** and **Dismiss**. The fix only adds lines to a `.gitignore`, keeps its line endings, and then asks git whether it worked. Secret values are never shown; only their kind and the names of the settings.
- Dock never rewrites Git history and never runs `git rm` for you. It prepares the command in a terminal for you to read.

**Refresh**
- **Refresh** moved next to the bell and now shows progress, waits for the work to finish, does not start a second scan if you click twice, and says what happened or what failed.

**Buttons**
- **Create New File** and **Create New Folder** buttons now sit right after Refresh.
- Files you added to Dock now have a **pin** button in place of the cross. Pinned files stay at the top with pinned projects. **Remove from Dock** is still in the right-click menu.

**New files and folders**
- The **Create New File** and **Create New Folder** buttons at the top always create in your **Dock workspace location**, whatever is selected in the list. Right-click a project or a folder, or use the small buttons on it, to create inside it. Dock shows where it will create the item and lets you change it, validates names (including Windows rules), asks for an extension when you leave it off, and never overwrites.
- The **Dock workspace location** is `Documents/Dock` by default. The first time you use a button at the top, Dock explains it and asks you to confirm or choose another folder. Change it later with **Dock: Manage Workspace Locations**. New folders and files made there appear in Dock right away.
- The **+** button and New Project are unchanged.

**A new logo**
- A new Dock logo with no background plate: a stack of files with a folded corner, drawn with continuous (Apple-style) corners and one consistent light source. It is used on the Marketplace page and in the README, and works on light and dark pages. The README logo now uses an absolute link, and the retired Visual Studio Marketplace badges were replaced with ones that work.

## 1.2.0

**A cleaner list**
- The list is flat, like the Explorer. Your projects are right there, with no extra "Projects" level to open.
- New folder icons, with a small dot: green means open in this window, orange means something needs a look.
- The title is now just "Dock", and there is a little space under it.
- Pinned projects come first and show a star.
- Hover over a project for **New File**, **New Folder** and **Pin**.

**The bell**
- A bell button after **+** replaces the old "Needs attention" and "Problems found" lists.
- It says in plain words what is wrong and where: keys written in code, a `.env` file git would upload, `node_modules` not ignored, changes not saved, commits not pushed, folders that cannot be found.
- Click a line to go to the exact file and line. Click the wrench to fix it. Click the cross to hide it.
- A "Checked and fine" part shows what is good.

**New**
- Add a **single file** to Dock, from the **+** menu, the Explorer, or an editor tab.
- **Add from Git URL.** Paste a link and Dock clones the project and adds it.
- **Free Up Space.** Find `node_modules` and other folders you can rebuild across all your projects, and remove them.
- **Stop Project.** Closes the terminals that Start Project opened.
- **Dock log** and **Report a Problem**, so bugs are easy to report.

**Changed**
- **+** now opens a menu.
- The New File and New Folder buttons moved from the top bar onto each project and folder.

## 1.1.1

New project icons, a Problems list with file and line, and plain-English messages.

## 1.1.0

A big update. A native list, notes, Start Project, Sets, Open on Web, Find My Projects, import from Project Manager, Check for Secrets, and Speed Up VS Code.

## 0.1.2

First public release.
