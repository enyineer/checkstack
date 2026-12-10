#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * The published `checkstack-scripts` bin. It only carries commands that work
 * from an installed package (inside any plugin workspace). Monorepo-only
 * tooling (`create`, ...) lives behind root `package.json` scripts and is not
 * reachable from here.
 */

const COMMANDS = ["plugin-pack"] as const;

function printUsage() {
  console.log("Usage: checkstack-scripts <command>");
  console.log("\nCommands:");
  console.log(
    "  plugin-pack   - Pack a plugin (or bundle) into a .tgz for distribution",
  );
}

const command = process.argv[2];

if (!command || command === "--help" || command === "-h") {
  printUsage();
  process.exit(command ? 0 : 1);
}

if (command === "plugin-pack") {
  // Dispatch to the plugin-pack module via `bun run` so it works whether the
  // bin is resolved from node_modules or run from a repo checkout.
  const scriptPath = path.resolve(
    new URL("commands/plugin-pack.ts", import.meta.url).pathname,
  );
  const result = spawnSync("bun", ["run", scriptPath, ...process.argv.slice(3)], {
    stdio: "inherit",
  });
  process.exit(result.status ?? 0);
}

console.error(`Unknown command: ${command} (available: ${COMMANDS.join(", ")})`);
printUsage();
process.exit(1);
