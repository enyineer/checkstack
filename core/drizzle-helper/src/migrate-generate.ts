#!/usr/bin/env bun
/**
 * `checkstack-migrate-generate [drizzle-kit generate flags]`
 *
 * Generates the next migration of the backend package in the current folder
 * from its `src/schema.ts`, with the one shared drizzle configuration
 * (`config.ts`). It is the `generate` script of every backend, so
 *
 *   bun run --filter '@checkstack/<pkg>-backend' generate
 *
 * works the same everywhere and prints "No schema changes" on a clean schema.
 * Extra flags (`--name`, `--custom`) go straight to `drizzle-kit generate`.
 *
 * Migrations are append-only: this only ever adds a file next to the existing
 * ones.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { drizzleKitArgs, planGenerate } from "./config";

const plan = planGenerate({
  exists: (file) => existsSync(path.resolve(file)),
  readPackageJson: () => readFileSync(path.resolve("package.json"), "utf8"),
});

if (plan.kind === "notABackend") {
  console.error(
    `checkstack-migrate-generate: ${process.cwd()} is not a backend package. Run it from the package that has the \`src/schema.ts\` (or \`src/backend/schema.ts\`).`,
  );
  process.exit(1);
}
if (plan.kind === "noTables") {
  console.log(
    `Nothing to generate: this plugin has no tables. To add some, create ${plan.schemaPath}, pass it as \`schema\` to registerInit(), and run this again.`,
  );
  process.exit(0);
}

const child = spawn(
  "drizzle-kit",
  [...drizzleKitArgs({ schemaPath: plan.schemaPath }), ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
);
child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (error) => {
  console.error(`checkstack-migrate-generate: could not run drizzle-kit: ${error.message}`);
  process.exit(1);
});
