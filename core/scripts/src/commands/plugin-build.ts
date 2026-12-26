#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { extractErrorMessage } from "@checkstack/common";

/** The command that builds the frontend remote of the package in `cwd`. */
export function viteBuildCommand({
  cwd,
  args,
}: {
  cwd: string;
  args: readonly string[];
}): string[] {
  const manifestPath = createRequire(path.join(cwd, "package.json")).resolve(
    "vite/package.json",
  );
  const { bin } = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    bin: { vite: string };
  };
  return [
    // Bun, also where Node is installed: the config imports TypeScript from
    // `@checkstack/frontend-api/federation`, which Node refuses to load from
    // node_modules.
    process.execPath,
    // Bun answers a failed `require.resolve` by downloading the package from
    // npm. The federation plugin probes for packages that way, and the build
    // would then bundle the published version instead of the installed one.
    "--no-install",
    path.join(path.dirname(manifestPath), bin.vite),
    "build",
    "--configLoader",
    "native",
    ...args,
  ];
}

if (import.meta.main) {
  try {
    const [command, ...args] = viteBuildCommand({
      cwd: process.cwd(),
      args: process.argv.slice(2),
    });
    const { status } = spawnSync(command!, args, { stdio: "inherit" });
    process.exit(status ?? 1);
  } catch (error) {
    console.error(
      `Could not start Vite: ${extractErrorMessage(error)}\nAdd "vite" to the devDependencies of this package and run \`bun install\`.`,
    );
    process.exit(1);
  }
}
