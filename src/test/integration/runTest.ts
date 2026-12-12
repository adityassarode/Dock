import * as path from "path";
import { runTests } from "@vscode/test-electron";

// Starts a real VS Code, installs Dock from this folder and runs the tests inside it.
async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, "../../../");
  const extensionTestsPath = path.resolve(__dirname, "./index");
  await runTests({ extensionDevelopmentPath, extensionTestsPath, launchArgs: ["--disable-extensions"] });
}

main().catch((err) => {
  console.error("Integration tests failed", err);
  process.exit(1);
});
