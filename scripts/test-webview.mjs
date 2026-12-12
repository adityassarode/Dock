// Runs the optional browser tests for the drawing page and the Find Projects page.
// Needs Playwright, which is not a normal dependency:   npm i --no-save playwright   &&   npx playwright install chromium
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const files = readdirSync("test-webview").filter((f) => f.endsWith(".test.mjs")).map((f) => `test-webview/${f}`);
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
