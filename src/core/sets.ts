/** The content of a .code-workspace file that opens these folders in this order. */
export function workspaceFileContent(folders: Array<{ path: string; name?: string }>): string {
  return JSON.stringify({ folders: folders.map((f) => (f.name ? { path: f.path, name: f.name } : { path: f.path })), settings: {} }, null, 2) + "\n";
}
