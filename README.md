# Dock for VS Code

**Browse another project without closing the one you’re working on.** Dock keeps your repositories, folders, and individual files in one sidebar. Open a file in your current editor, switch to another folder, or bring several projects into one workspace.

[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=adityassarode.dock) · [User guide](docs/guide.md)

![Dock in VS Code, from the welcome tour to adding projects, reviewing notifications, and finding repositories.](images/demo.gif)

## Try it with two projects

1. Select **Dock** in the Activity Bar. Choose **Add Folder**, then use **+** to add a second project.
2. Expand that project and select a file. It opens in the current editor while your workspace stays in place.
3. When you want to switch workspaces, press **Ctrl+Alt+O** (**⌘⌥O** on macOS), type a project name, and press **Enter**.

Already have a directory full of repositories? Run **Dock: Find My Projects…** from the Command Palette and choose which ones to add. You can also right-click a folder or file in Explorer and choose **Add to Dock**.

![Find Projects shows three new repositories, the files Dock recognized, and the option to add all three.](images/find-projects.png)

## Find a project by what you were doing

Right-click a project, choose **Set Note…**, and write a reminder such as *Check pagination on the search endpoint*. Next time, type `pagination` in the switcher. You don’t need to remember the folder name.

![The switcher matches the word pagination in the note for Atlas API and offers to open a new window, launch a terminal, or add the project to the workspace.](images/switcher.png)

## Work across repositories

Keep the frontend open while you check an API route. Expand the API project in Dock and select `routes.py`. Your frontend tab stays open beside it.

![Atlas API expanded in Dock with routes.py open beside search.ts. Open Folders lists the three folders in this window.](images/workspace.png)

- **Pins** keep a project or a single file like `Release notes.md` at the top. Right-click it and choose **Pin to Top**.
- **Groups** organize your saved projects. Choose **Move to Group…** to put related repositories together.
- **Open Folders** lists the folders in this window when you have more than one open. The first is marked **Primary**.

[See the sidebar in a dark theme](docs/guide.md#read-the-sidebar)

### Open a frontend and API together

Run **Dock: Create Set…**, select both projects, and name the set *Local stack*. Next time, choose **Dock: Open Set…** and select *Local stack* to open both folders in one workspace.

![The set picker offers Local stack with two projects and Search services with three.](images/sets.png)

### Save the commands you run every day

Right-click a project and choose **Edit Commands…**. Mark the development server to run with **Start Project**. Keep tests and linting available through **Run Command…** for when you need them.

![Atlas API commands with the development server marked for startup, plus separate test and lint commands.](images/commands.png)

Each startup command gets its own terminal. **Stop Project** closes the terminals Dock started for that project.

### Create a file in the right folder

Right-click the API project and choose **Create New File**. Enter `docs/search.md` to create the file and any missing folders. Check the destination under the input before pressing **Enter**.

![The New File prompt confirms that docs/search.md will be created in Atlas API.](images/create-file.png)

The **Create New File** and **Create New Folder** buttons at the top of Dock use your default location, initially `Documents/Dock`. Change it with **Dock: Manage Workspace Locations…**.

## Before you commit

Open the bell in Dock to review uncommitted changes, unpushed commits, and files such as `.env` that Git may include. Run **Dock: Check for Secrets** to look for common credentials and large files in a local project.

Review staged changes yourself. A scan can miss credentials, and adding a file to `.gitignore` won’t remove it from Git history. Rotate any key you’ve exposed.

![Dock notifications group an unignored .env file and uncommitted changes by priority.](images/notifications.png)

## Installation and privacy

Dock requires VS Code 1.88 or later. To install from Quick Open (**Ctrl+P** or **⌘P**), enter `ext install adityassarode.dock`.

Dock stores its project list in VS Code and sends no usage telemetry. Project exports can include paths, notes, and saved commands. Review the JSON before sharing it.

[Shortcuts and settings](docs/guide.md#shortcuts-and-settings) · [Troubleshooting](docs/guide.md#troubleshooting) · [Report an issue](https://github.com/adityassarode/Dock/issues) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
