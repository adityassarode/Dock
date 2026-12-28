<div align="center">

<img src="media/icon.png" width="104" alt="Dock logo" />

# Dock

**A project manager for VS Code. Browse other repositories without closing your workspace.**

[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=adityassarode.dock) · [User guide](docs/guide.md) · [Changelog](CHANGELOG.md)

</div>

Open an API route beside your frontend code, launch both projects as a set, or copy the keys and dependencies you need for a new service. To switch projects, press **Ctrl+Alt+O** (**⌘⌥O** on macOS) and search by name or note.

![Dock in VS Code showing how to add projects, check notifications, and find repositories.](images/demo.gif)

## Add your first project

Select **Dock** in the Activity Bar, then **Add Folder**. Use **+** beside **Projects** to add another folder, save an individual file, or clone a Git repository. You can also right-click a file or folder in Explorer and choose **Add to Dock**.

![The Add your projects and files page in Dock’s VS Code walkthrough, with Add to Dock and Find My Projects actions.](images/add-projects.png)

## Find repositories on your computer

Choose **+ → Find My Projects…** to review discovered projects. Each result shows its path and the file that identified it. Check the repositories you want. In this example, **Add 2 selected** saves both Python projects. Use **Scan another folder…** for a directory outside the usual locations.

![Find Projects shows two Python projects selected for import, one unchecked Node.js project, and expandable scan details.](images/find-projects.png)

## Open related projects together

Expand a folder in **Projects** to browse its files. Select a file to open it in the current editor. **Open Folders** shows the folders in the current VS Code window when it contains more than one. The star marks the first folder in the workspace.

<img src="images/open-folders.png" width="360" alt="Open Folders with Orbit Web marked Primary, followed by Team docs and Atlas API." />

To reopen the same combination later, run **Dock: Create Set…** from the Command Palette. Select your projects and name the set. Run **Dock: Open Set…** to bring them back in one window.

## Reuse API keys and requirements

Both lists follow you across projects. Choose **+** to add an entry, the pencil to edit it, or right-click to delete it.

- **Copy one** with the icon on its row.
- **Copy several** by selecting rows with Ctrl, ⌘, or Shift. Click the copy icon in the section header or press **Ctrl+C** (**⌘C** on macOS).

### My API Keys

Enter a variable name such as `GOOGLE_API_KEY` and its value. Dock stores both in VS Code SecretStorage and masks the value in the sidebar. Copying the selection puts one `NAME=value` line per key on your clipboard, ready to paste into a local `.env` file.

<img src="images/my-api-keys.png" width="360" alt="My API Keys with GOOGLE_API_KEY and OPENAI_API_KEY selected together. All three values are masked." />

### My Requirements

Save a package name or a version constraint. Copy the selected lines into `requirements.txt` with the version pins intact.

<img src="images/my-requirements.png" width="360" alt="My Requirements with fastapi==0.115.0 and langgraph selected for copying." />

You control where to paste. Neither list writes project files or installs packages. Clipboard history can retain copied secrets. Deleting a key from Dock leaves it active with its provider.

## Common tasks

| To do this | In Dock |
| --- | --- |
| Pick up where you left off | Choose **Set Note…** on a project. Search for a word from the note in **Switch Project…**. |
| Keep a file or repository handy | Right-click it and choose **Pin to Top**. |
| Start a dev server | Save the command under **Edit Commands…** and mark it **Run on Start Project**. Use **Stop Project** to close its terminal. |
| Review Git changes | Open the bell to check uncommitted work, unpushed commits, and sensitive files Git could include. |

## Installation and privacy

Dock requires VS Code 1.88 or later. To install from Quick Open, press **Ctrl+P** (**⌘P** on macOS), enter `ext install adityassarode.dock`, and press **Enter**.

Dock sends no usage telemetry. Project exports include paths, notes, and saved commands. Both personal lists stay out of exports. Review staged changes before committing, even after running **Dock: Check for Secrets**.

[Settings and shortcuts](docs/guide.md#shortcuts-and-settings) · [Troubleshooting](docs/guide.md#troubleshooting) · [Report an issue](https://github.com/adityassarode/Dock/issues) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
