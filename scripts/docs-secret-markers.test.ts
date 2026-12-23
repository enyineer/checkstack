/**
 * Guard: the docs show the ONE secret marker that exists, `secret()`.
 *
 * They used to show `configSecret(...)`, which no package exports, and
 * `configString({ "x-secret": true })`, which does not compile. An author who
 * works around the type with a plain `z.string()` stores the credential in the
 * clear.
 */
import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import * as backendApi from "../core/backend-api/src/index.ts";
import * as common from "../core/common/src/index.ts";

const ROOT = path.join(import.meta.dir, "..");

/** What the pages teach about secrets, and where it is imported from. */
const TAUGHT: ReadonlyArray<[object, readonly string[]]> = [
  [common, ["secret", "SECRET_CLEAR_SENTINEL", "defineSettings", "Versioned", "migrationChain"]],
  [
    backendApi,
    ["secret", "mergeConfigSecrets", "readConfigView", "healStoredConfigs", "withConfigMeta"],
  ],
];

it("no page or template marks a secret in a way that does not exist", () => {
  const hits: string[] = [];
  for (const pattern of [
    "docs/src/content/docs/**/*.{md,mdx}",
    "core/scripts/src/templates/**/*",
    "{core,plugins}/*/README.md",
  ]) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      const lines = readFileSync(path.join(ROOT, file), "utf8").split("\n");
      for (const [index, line] of lines.entries()) {
        if (
          /\bconfigSecret\b|config(?:String|Number)\(\s*\{[^}]*"x-secret"\s*:/.test(line) ||
          // One object since 1.0: `withConfigMeta({ schema, meta })`.
          /\bwithConfigMeta\((?!\{|\)|`)/.test(line)
        ) {
          hits.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      }
    }
  }
  expect(hits).toEqual([]);
});

it("everything the secret pages import exists", () => {
  for (const [module, names] of TAUGHT) {
    for (const name of names) expect(module).toHaveProperty(name);
  }
});
