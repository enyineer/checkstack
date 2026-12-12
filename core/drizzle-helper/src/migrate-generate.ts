#!/usr/bin/env bun
/**
 * `checkstack-migrate-generate [drizzle-kit generate flags]`
 *
 * Generates the next migration of the backend package in the current folder
 * from its `src/schema.ts`, with the one shared drizzle config
 * (`../drizzle.config.ts`). It is the `generate` script of every backend, so
 *
 *   bun run --filter '@checkstack/<pkg>-backend' generate
 *
 * works the same everywhere and prints "No schema changes" on a clean schema.
 * Extra flags (`--name`, `--custom`) go straight to `drizzle-kit generate`.
 *
 * Migrations are append-only: this only ever adds a file next to the existing
 * ones (see `.claude/rules/migrations.md`).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BACKEND_SCHEMA_PATH, resolveSchemaPath } from "./config";

const configPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle.config.ts",
);

if (
  resolveSchemaPath({ exists: (file) => existsSync(path.resolve(file)) }) ===
  undefined
) {
  console.error(
    `checkstack-migrate-generate: ${BACKEND_SCHEMA_PATH} (or src/backend/schema.ts of a single-package plugin) not found in ${process.cwd()}. Run it from a backend package folder.`,
  );
  process.exit(1);
}

const child = spawn(
  "drizzle-kit",
  ["generate", "--config", configPath, ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
);
child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (error) => {
  console.error(`checkstack-migrate-generate: could not run drizzle-kit: ${error.message}`);
  process.exit(1);
});
