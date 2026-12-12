// Runs every unit test file in out/test (not the integration tests, which need a real VS Code).
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const files = readdirSync("out/test").filter((f) => f.endsWith(".test.js")).map((f) => `out/test/${f}`);
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
