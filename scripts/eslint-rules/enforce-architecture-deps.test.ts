import { describe, expect, it } from "bun:test";
import { Linter } from "eslint";
import { enforceArchitectureDeps } from "./enforce-architecture-deps.mjs";

/** The messages the rule reports for `code` in a file of the given package. */
function lint({ pkg, code }: { pkg: string; code: string }): string[] {
  const linter = new Linter({ cwd: "/repo" });
  return linter
    .verify(
      code,
      [
        {
          files: ["**/*.ts"],
          languageOptions: { ecmaVersion: 2022, sourceType: "module" },
          plugins: { checkstack: { rules: { "enforce-architecture-deps": enforceArchitectureDeps } } },
          rules: { "checkstack/enforce-architecture-deps": "error" },
        },
      ],
      `/repo/core/${pkg}/src/index.ts`,
    )
    .map((message) => message.message);
}

const imports = (name: string) => `import { x } from "${name}"; x();`;

describe("enforce-architecture-deps", () => {
  it("keeps backend packages out of the browser, their contract packages included", () => {
    for (const name of [
      "@checkstack/healthcheck-backend",
      "@checkstack/healthcheck-backend-api",
      "@checkstack/backend-api",
      "@checkstack/queue-api",
      "@checkstack/cache-api",
    ]) {
      for (const pkg of ["healthcheck-frontend", "healthcheck-common"]) {
        expect(lint({ pkg, code: imports(name) }), `${pkg} -> ${name}`).toHaveLength(1);
      }
    }
  });

  it("sees every way to import a module", () => {
    for (const code of [
      `await import("@checkstack/healthcheck-backend-api");`,
      `export { x } from "@checkstack/healthcheck-backend-api";`,
      `export * from "@checkstack/healthcheck-backend-api";`,
      `require("@checkstack/healthcheck-backend-api");`,
      imports("@checkstack/healthcheck-backend-api/testing"),
    ]) {
      expect(lint({ pkg: "healthcheck-frontend", code }), code).toHaveLength(1);
    }
  });

  it("holds a contract package to the backend's rules", () => {
    expect(
      lint({ pkg: "healthcheck-backend-api", code: imports("@checkstack/ui") }),
    ).toHaveLength(1);
    expect(
      lint({ pkg: "healthcheck-backend-api", code: imports("@checkstack/backend-api") }),
    ).toEqual([]);
  });

  it("allows backends the contracts of other backends, and everybody the common packages", () => {
    expect(
      lint({ pkg: "slo-backend", code: imports("@checkstack/healthcheck-backend-api") }),
    ).toEqual([]);
    for (const pkg of ["slo-backend", "slo-frontend", "slo-common"]) {
      expect(lint({ pkg, code: imports("@checkstack/catalog-common") })).toEqual([]);
    }
  });
});
