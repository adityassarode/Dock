# Dock for VS Code

**Browse another project without closing the one you’re working on.** Dock keeps your repositories, folders, and individual files in one sidebar. Open a file in your current editor, switch to another folder, or bring several projects into one workspace.

[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=adityassarode.dock) · [Watch the 27-second demo](images/walkthrough.mp4) · [User guide](docs/guide.md)

![With search.ts open in the frontend, expand Atlas API, open src/routes.py, and return to the original tab.](images/browse.gif)

## Try it with two projects

1. Select **Dock** in the Activity Bar. Choose **Add Folder**, then use **+** to add a second project.
2. Expand that project and select a file. It opens in the current editor while your workspace stays in place.
3. When you want to switch workspaces, press **Ctrl+Alt+O** (**⌘⌥O** on macOS), type a project name, and press **Enter**.

Already have a directory full of repositories? Run **Dock: Find My Projects…** from the Command Palette and choose which ones to add. You can also right-click a folder or file in Explorer and choose **Add to Dock**.

## Find a project by what you were doing

Right-click a project, choose **Set Note…**, and write a reminder such as *Check pagination on the search endpoint*. Next time, type `pagination` in the switcher. You don’t need to remember the folder name.

![The switcher matches the word pagination in the note for Atlas API and offers to open a new window, launch a terminal, or add the project to the workspace.](images/switcher.png)

## Work across repositories

| What you need | How to do it |
| --- | --- |
| Keep a repository handy | Right-click it and choose **Pin to Top**. Use **Move to Group…** to organize related projects. |
| Open your frontend and API together | Run **Dock: Create Set…**, select both, and name the set. Use **Dock: Open Set…** to reopen them together. |
| Run the same commands every morning | Choose **Start Project** and select the commands to remember. Each runs in its own terminal. |
| Keep a checklist close by | Add a single file, such as `Release notes.md`, and find it in the sidebar or switcher. |

**Open Folders** shows the folders in the current window when you have more than one open. Your saved library stays available above it.

![The Dock sidebar lists eight projects and two sets. Open Folders shows the three folders in this workspace.](images/workspace.png)

## Before you commit

Open the bell in Dock to review uncommitted changes, unpushed commits, and files such as `.env` that Git may include. Run **Dock: Check for Secrets** to look for common credentials and large files in a local project.

Review staged changes yourself. A scan can miss credentials, and adding a file to `.gitignore` won’t remove it from Git history. Rotate any key you’ve exposed.

![Dock notifications group an unignored .env file and uncommitted changes by priority.](images/notifications.png)

## Installation and privacy

Dock requires VS Code 1.88 or later. To install from Quick Open (**Ctrl+P** or **⌘P**), enter `ext install adityassarode.dock`.

Dock stores its project list in VS Code and sends no usage telemetry. Project exports can include paths, notes, and saved commands. Review the JSON before sharing it.

[Shortcuts and settings](docs/guide.md#shortcuts-and-settings) · [Troubleshooting](docs/guide.md#troubleshooting) · [Report an issue](https://github.com/adityassarode/Dock/issues) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
