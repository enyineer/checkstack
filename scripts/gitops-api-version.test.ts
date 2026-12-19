import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";
import { CHECKSTACK_API_VERSION } from "../core/gitops-common/src";

/**
 * The current GitOps apiVersion is `checkstack.io/v1`. `checkstack.io/v1alpha1`
 * stays accepted FOREVER as an alias, but nothing should ADVERTISE it any more:
 * docs, kind examples, stories and placeholders all write the current version.
 *
 * This guard fails when `checkstack.io/v1alpha1` (the value, not prose about
 * it) reappears in a doc page or in an example. The only allowed places are:
 *
 *  - the one docs page that documents the alias (`concepts/gitops.md`),
 *  - `overview.ts`, whose versions section documents the alias for the UI, and
 *  - `scripts/fixtures/gitops-kind-examples.json`, the frozen historical
 *    examples that must keep validating (the backwards-compat guard in
 *    `gitops-kind-docs.test.ts`).
 *
 * A manifest that writes the old spelling as its `apiVersion` field is the
 * thing to forbid; prose like "checkstack.io/v1alpha1 is accepted as an alias"
 * is fine.
 */

/** The single docs page allowed to mention the alias. */
const ALIAS_DOC_FILE = "docs/src/content/docs/user-guide/concepts/gitops.md";

/** Files allowed to contain the literal manifest field. */
const ALLOWED_FIELD_LITERAL_FILES = new Set([
  // The frozen historical examples: accepted before the v1 rename, kept so a
  // form change can never stop accepting YAML users already committed.
  "scripts/fixtures/gitops-kind-examples.json",
]);

/** The YAML field literal, with or without quotes / in a JSON Schema `const`. */
const FIELD_LITERAL = /(?:apiVersion:\s*"?|const:\s*")checkstack\.io\/v1alpha1/;

async function files(glob: string): Promise<string[]> {
  const found: string[] = [];
  for await (const file of new Glob(glob).scan(".")) {
    if (file.includes("node_modules")) continue;
    found.push(file);
  }
  return found.toSorted();
}

describe("GitOps apiVersion is v1 everywhere, v1alpha1 only as the documented alias", () => {
  it("the current version is the stable v1", () => {
    expect(CHECKSTACK_API_VERSION).toBe("checkstack.io/v1");
  });

  it("only the alias doc page mentions v1alpha1 in the docs", async () => {
    const pages = await files("docs/src/content/docs/**/*.{md,mdx}");
    expect(pages).toContain(ALIAS_DOC_FILE);
    const offenders = pages.filter(
      (file) =>
        file !== ALIAS_DOC_FILE &&
        readFileSync(file, "utf8").includes("checkstack.io/v1alpha1"),
    );
    expect(offenders).toEqual([]);
    // And the one page really documents the alias.
    expect(readFileSync(ALIAS_DOC_FILE, "utf8")).toContain(
      "checkstack.io/v1alpha1",
    );
  });

  it("no doc page writes v1alpha1 as a manifest field", async () => {
    const pages = await files("docs/src/content/docs/**/*.{md,mdx}");
    const offenders = pages.filter((file) =>
      FIELD_LITERAL.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("no source file writes v1alpha1 as a manifest field, except the frozen examples", async () => {
    const sources = await files("{core,plugins,scripts}/**/*.{ts,tsx,json}");
    const offenders = sources.filter(
      (file) =>
        // Test files exercise the alias on purpose; they are not examples.
        !file.endsWith(".test.ts") &&
        !file.endsWith(".test.tsx") &&
        !ALLOWED_FIELD_LITERAL_FILES.has(file) &&
        FIELD_LITERAL.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
