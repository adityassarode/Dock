import * as vscode from "vscode";

/** A workbench-themed confirmation. Enter on the default row and Escape both cancel. */
export async function confirmAction(title: string, action: string, detail: string): Promise<boolean> {
  const answer = await vscode.window.showQuickPick([{ label: "Cancel" }, { label: action, detail }], {
    title,
    placeHolder: "Select an action or press Escape to cancel.",
  });
  return answer?.label === action;
}
