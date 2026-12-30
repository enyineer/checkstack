import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  CHECKSTACK_API_VERSION,
  DEPRECATED_CHECKSTACK_API_VERSIONS,
} from "../core/gitops-common/src";

/**
 * The GitOps apiVersion is `checkstack.dev/v1`. The former `checkstack.io`
 * spelling is deprecated: it is read for objects that already exist and
 * rejected for new ones, so nothing may advertise it. A kind is identified by
 * its namespace as well as its name, so only the helper module in gitops-common
 * may build an identity.
 */

/** The former domain, spelled so this guard does not list itself. */
const FORMER_DOMAIN = ["checkstack", "io"].join(".");

/** The only places that may name the former domain. */
const ALLOWED: ReadonlyArray<RegExp> = [
  // History: released changelogs, changesets describing the change,
  // append-only migrations and the manifests of a released version.
  /(^|\/)CHANGELOG\.md$/,
  /^\.changeset\//,
  /\/drizzle\//,
  /^core\/e2e\/upgrade\/manifests-0\.149\//,
  // Frozen examples that must keep validating for existing objects, and the
  // persisted-id snapshot that is migrated forward.
  /^scripts\/fixtures\/gitops-kind-examples\.json$/,
  /^scripts\/persisted-ids\.b7\.snapshot\.json$/,
  // The one definition of the deprecated spelling.
  /^core\/gitops-common\/src\/namespace\.ts$/,
  /^core\/gitops-common\/src\/deprecated-spelling\.ts$/,
  // The page that documents the deprecation, and the index generated from it.
  /^docs\/src\/content\/docs\/user-guide\/concepts\/gitops\.md$/,
  /^core\/ai-backend\/src\/generated\/docs-index\.ts$/,
  // Tests of the deprecated spelling.
  /\.test\.tsx?$/,
];

const tracked = (): string[] => {
  const listed = Bun.spawnSync([
    "git",
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
  ]);
  return listed.stdout.toString().split("\n").filter(Boolean);
};

const read = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    // Deleted in the working tree, or a directory entry of a submodule.
    return "";
  }
};

/** `${kind}::${name}` and its relatives, the identity without a namespace. */
const HAND_BUILT_IDENTITY =
  /\$\{(?:[\w.]*\.)?[kK]ind\}(?:::|:|\/)\$\{(?:[\w.]*\.)?(?:name|entityName)\}/;

describe("GitOps apiVersion and kind namespaces", () => {
  it("the current version is checkstack.dev/v1", () => {
    expect(CHECKSTACK_API_VERSION).toBe("checkstack.dev/v1");
    expect(DEPRECATED_CHECKSTACK_API_VERSIONS).toHaveLength(2);
  });

  it("names the former domain only where it has to", () => {
    const offenders = tracked().filter(
      (file) =>
        !ALLOWED.some((pattern) => pattern.test(file)) &&
        read(file).includes(FORMER_DOMAIN),
    );
    expect(offenders).toEqual([]);
  });

  it("builds no identity from kind and name alone", () => {
    expect("`${prov.kind}::${prov.entityName}`").toMatch(HAND_BUILT_IDENTITY);
    const offenders = tracked().filter(
      (file) =>
        /^(core|plugins)\/[^/]+\/src\/.*\.tsx?$/.test(file) &&
        /gitops/.test(file) &&
        !/\.test\.tsx?$/.test(file) &&
        file !== "core/gitops-common/src/namespace.ts" &&
        HAND_BUILT_IDENTITY.test(read(file)),
    );
    expect(offenders).toEqual([]);
  });
});
