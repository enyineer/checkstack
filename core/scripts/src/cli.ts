#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * The published `checkstack-scripts` bin. It only carries commands that work
 * from an installed package (inside any plugin workspace). Monorepo-only
 * tooling (`create`, ...) lives behind root `package.json` scripts and is not
 * reachable from here.
 */

const COMMANDS = {
  "plugin-build": {
    script: "commands/plugin-build.ts",
    summary: "Build a plugin's frontend into the remote the host loads",
  },
  "plugin-pack": {
    script: "commands/plugin-pack.ts",
    summary: "Audit (doctor), typecheck, lint and pack a plugin into a .tgz",
  },
  doctor: {
    script: "commands/doctor.ts",
    summary: "Audit a plugin: AI exposure, IA placement, docs, gates, bounds",
  },
  compat: {
    script: "commands/compat.ts",
    summary: "Check a plugin's @checkstack/* imports against the installed host",
  },
} as const;

type CommandName = keyof typeof COMMANDS;

function isCommand(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name);
}

function printUsage() {
  console.log("Usage: checkstack-scripts <command>");
  console.log("\nCommands:");
  for (const [name, { summary }] of Object.entries(COMMANDS)) {
    console.log(`  ${name.padEnd(12)} - ${summary}`);
  }
}

const command = process.argv[2];

if (!command || command === "--help" || command === "-h") {
  printUsage();
  process.exit(command ? 0 : 1);
}

if (isCommand(command)) {
  // Dispatch to the command module via `bun run` so it works whether the bin
  // is resolved from node_modules or run from a repo checkout.
  const scriptPath = path.resolve(
    new URL(COMMANDS[command].script, import.meta.url).pathname,
  );
  const result = spawnSync("bun", ["run", scriptPath, ...process.argv.slice(3)], {
    stdio: "inherit",
  });
  process.exit(result.status ?? 0);
}

console.error(
  `Unknown command: ${command} (available: ${Object.keys(COMMANDS).join(", ")})`,
);
printUsage();
process.exit(1);
