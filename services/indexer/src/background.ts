/**
 * Combined background runner (indexer + worker) for single-container PaaS tiers.
 * Forwards SIGTERM/SIGINT to both children and exits immediately if either dies.
 */

import { spawn } from "node:child_process";

const children = [
  spawn(process.execPath, ["--experimental-strip-types", "services/indexer/src/main.ts"], { stdio: "inherit" }),
  spawn(process.execPath, ["--experimental-strip-types", "services/worker/src/main.ts"], { stdio: "inherit" }),
];

let exiting = false;
function shutdown(code: number): void {
  if (exiting) return;
  exiting = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 3_000).unref();
}

for (const child of children) {
  child.on("exit", (code) => shutdown(code ?? 1));
}
process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
