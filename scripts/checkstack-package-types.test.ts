/**
 * Guard (G2 of the 1.0 extensibility audit): `package.json#checkstack.type` has
 * ONE vocabulary. `CHECKSTACK_PACKAGE_TYPES` (`@checkstack/common`) is the
 * source; the ESLint package-metadata rule keeps a literal copy (it is plain
 * `.mjs`, run before anything is compiled) and this test fails when the copy
 * drifts, and when a package in the repo uses a type the vocabulary lacks.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CHECKSTACK_PACKAGE_TYPES,
  NON_LOADABLE_PACKAGE_TYPES,
  installPackageMetadataSchema,
  pluginPackageTypeSchema,
} from "../core/common/src/plugin-metadata";
import { discoverWorkspacePackages } from "./workspace-packages";

const ROOT = path.join(import.meta.dir, "..");

describe("checkstack.type vocabulary", () => {
  it("the ESLint rule lists exactly the shared vocabulary", () => {
    const rule = readFileSync(
      path.join(ROOT, "scripts/eslint-rules/enforce-package-metadata.mjs"),
      "utf8",
    );
    const match = /const VALID_TYPES = \[([^\]]*)\]/.exec(rule);
    const listed = [...(match?.[1] ?? "").matchAll(/"([^"]+)"/g)].map(
      (entry) => entry[1],
    );
    expect(listed.toSorted()).toEqual([...CHECKSTACK_PACKAGE_TYPES].toSorted());
  });

  it("every package in the repo declares a type of the vocabulary", async () => {
    const unknown: string[] = [];
    for (const pkg of await discoverWorkspacePackages(ROOT)) {
      const type = pkg.checkstack?.type;
      if (
        type !== undefined &&
        !(CHECKSTACK_PACKAGE_TYPES as readonly string[]).includes(String(type))
      ) {
        unknown.push(`${pkg.name}: ${String(type)}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it("tooling is known but never installable", () => {
    expect(CHECKSTACK_PACKAGE_TYPES).toContain("tooling");
    expect(NON_LOADABLE_PACKAGE_TYPES).toContain("tooling");
    expect(pluginPackageTypeSchema.safeParse("tooling").success).toBe(false);
    const result = installPackageMetadataSchema.safeParse({
      name: "@acme/tool",
      version: "1.0.0",
      description: "d",
      author: "a",
      license: "MIT",
      checkstack: { type: "tooling" },
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("not an installable plugin");
  });
});
