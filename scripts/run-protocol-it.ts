#!/usr/bin/env bun
/**
 * Run the real-protocol integration suites against `docker-compose-it.yml`.
 *
 * Discovers every `*.it.test.ts` that uses `describeItService(` (from
 * `@checkstack/test-utils-backend`) and runs just those with
 * `CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1`. Other integration suites (real
 * Postgres/Redis lane) are deliberately NOT run here: they need their own
 * services and belong to the `integration` job.
 *
 * Extra args pass through to `bun test` (`bun run test:it:protocols --bail`);
 * positional args narrow the files (substring match).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const filters = args.filter((arg) => !arg.startsWith("-"));
const flags = args.filter((arg) => arg.startsWith("-"));

const listed = spawnSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "*.it.test.ts"],
  { encoding: "utf8" },
).stdout;

const files = listed
  .split("\n")
  .filter((file) => file.length > 0 && !file.includes("node_modules/"))
  .filter((file) => {
    const source = readFileSync(file, "utf8");
    return (
      source.includes("describeItService(") || source.includes("describeItInProcess(") ||
      source.includes("describeItOptIn(")
    );
  })
  .filter((file) => filters.length === 0 || filters.some((filter) => file.includes(filter)));

if (files.length === 0) {
  console.error("No protocol integration test files found.");
  process.exit(1);
}

console.log(`==> protocol integration tests (${files.length} files)`);
const result = spawnSync("bun", ["test", "--timeout", "90000", ...flags, ...files], {
  stdio: "inherit",
  env: { ...process.env, CHECKSTACK_IT: "1", CHECKSTACK_IT_PROTOCOLS: "1" },
});
process.exit(result.status ?? 1);
