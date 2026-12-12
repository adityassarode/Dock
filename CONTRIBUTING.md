# Contributing to Dock

Thank you for helping! Bug reports, ideas and pull requests are all welcome.

## Set up

```bash
git clone https://github.com/adityassarode/Dock.git
cd Dock
npm install
```

## Everyday commands

```bash
npm test                  # fast tests (about 1 second)
npm run build             # build dist/extension.js
npm run package           # make the .vsix file
npm run test:integration  # runs the tests inside a real VS Code (needs a display)
```

Press `F5` in VS Code to start a second window with your changes.

## Testing

- `npm test` compiles and runs every unit test in `src/test` (they use real `git` repositories in temporary folders, and a recording fake of the VS Code API).
- `npm run test:webview` drives the Find Projects page in headless Chromium, with the same content security policy VS Code applies. It needs `npm i --no-save playwright` and `npx playwright install chromium` first.
- `npm run test:integration` runs the extension in a real VS Code.

## How the code is organised

| Folder or file | What it holds |
| --- | --- |
| `src/core/` | Plain logic with no VS Code code inside: checks, notes, cleanup, git, links |
| `src/core/gitintel.ts` | The Git checks. Asks git itself (`check-ignore`, `ls-files`), builds the problems and the `.gitignore` fix |
| `src/core/discovery.ts`, `paths.ts` | Finding projects, and comparing real locations |
| `src/core/workspace.ts` | Workspace locations and file name rules |
| `media/find/` | The Find Projects page. Plain JavaScript, no build step. Text from the computer is only ever inserted as text, never as HTML |
| `src/findProjects.ts`, `newItem.ts`, `locations.ts`, `refresh.ts` | Find My Projects, New File and Folder, Dock workspace locations, the Refresh button |
| `src/projectsTree.ts` | The list in the sidebar |
| `src/notifications.ts` | The bell list |
| `src/ops.ts` | What each command does |
| `src/store.ts` | Saving your projects, files and sets |
| `src/test/` | Tests. `fake.ts` is a small fake of the VS Code API |

## Rules we follow

- Words shown to people are short, plain English.
- Nothing opens, closes or deletes by surprise.
- Dock makes no network calls and collects no data.
- Every new check or command gets a test.
