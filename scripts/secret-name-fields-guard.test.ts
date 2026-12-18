/**
 * Guard for a bug class found in on-call: an API input that names a secret
 * (`externalServiceSecret`) let anyone who could save the object send ANY
 * platform secret to an external service. A field that names a secret BY NAME
 * must be authorized like a `${{ secrets.NAME }}` reference (the secrets use
 * rule, a read scope and an existence check), not accepted as a free string.
 *
 * This test fails when a contract or schema file gains a property called
 * `<something>ServiceSecret`, `secretName`, `<something>SecretName` or `...SecretRef`, until it is added below with
 * the place its authorization is decided and tested.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");

/** `file` -> property -> where the authorization is decided AND tested. */
const REVIEWED: Record<string, Record<string, string>> = {
  "core/oncall-common/src/rpc-contract.ts": {
    externalServiceSecret:
      "core/oncall-backend/src/service-secret-access.ts (decideServiceSecret), pinned by service-secret-access.test.ts",
  },
  "core/outbound-proxy-common/src/proxy-settings.ts": {
    credentialsSecretName:
      "core/outbound-proxy-backend/src/mirror-secret-access.ts (decideMirrorSecrets, enforced in the settings beforeChange hook), pinned by mirror-secret-access.test.ts",
  },
  "core/oncall-common/src/schemas.ts": {
    hasServiceSecret: "output only: a boolean, never the name",
  },
  "core/secrets-common/src/usage.ts": {
    secretName:
      "output only: names a secret in a usage listing, never accepted as input",
  },
};

const PROPERTY =
  /^\s*((?:[a-z][a-zA-Z]*(?:ServiceSecret|SecretName|SecretRef))|secretName|secretRef)\??\s*:/;

function findings(): Array<{ file: string; property: string }> {
  const found: Array<{ file: string; property: string }> = [];
  for (const pattern of ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: root })) {
      if (/\.(test|it\.test)\.ts$|\/generated\/|\.d\.ts$/.test(file)) continue;
      if (!/(common|api)\/src\//.test(file)) continue;
      for (const line of readFileSync(path.join(root, file), "utf8").split(
        "\n",
      )) {
        const match = PROPERTY.exec(line);
        if (match?.[1]) found.push({ file, property: match[1] });
      }
    }
  }
  return found;
}

describe("secret-name input fields are reviewed", () => {
  test("every property that names a secret has a reviewed authorization", () => {
    const unreviewed = findings().filter(
      ({ file, property }) => REVIEWED[file]?.[property] === undefined,
    );
    expect(unreviewed).toEqual([]);
  });

  test("the reviewed list has no stale entries", () => {
    const present = new Set(
      findings().map(({ file, property }) => `${file}:${property}`),
    );
    const stale = Object.entries(REVIEWED).flatMap(([file, props]) =>
      Object.keys(props)
        .filter((property) => !present.has(`${file}:${property}`))
        .map((property) => `${file}:${property}`),
    );
    expect(stale).toEqual([]);
  });

  test("the guard sees the on-call field (it would fail if it were not reviewed)", () => {
    expect(findings()).toContainEqual({
      file: "core/oncall-common/src/rpc-contract.ts",
      property: "externalServiceSecret",
    });
  });
});
