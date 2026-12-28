import * as vscode from "vscode";

export type FolderState = "base" | "open" | "work";

export interface IconProvider {
  folder(state: FolderState, expanded?: boolean): { light: vscode.Uri; dark: vscode.Uri };
}

/** The project folder icons are plain files in the extension, one set for light and one for dark themes. */
export function createIconProvider(ctx: vscode.ExtensionContext): IconProvider {
  const file = (state: FolderState, theme: "light" | "dark", expanded: boolean): vscode.Uri => vscode.Uri.joinPath(ctx.extensionUri, "media", "icons", `folder-${state}${expanded ? "-expanded" : ""}-${theme}.svg`);
  return {
    folder: (state, expanded = false) => ({ light: file(state, "light", expanded), dark: file(state, "dark", expanded) }),
  };
}
