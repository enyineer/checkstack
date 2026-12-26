import { describe, expect, it } from "bun:test";
import path from "node:path";
import { ESLint } from "eslint";

/**
 * Runs the REAL repo ESLint config (so the rule's wiring in eslint.config.mjs is
 * covered too) over a fixture string linted "as" a file of a given package.
 */
const root = path.resolve(import.meta.dir, "../..");
const eslint = new ESLint({ cwd: root });

async function lint({ filePath, code }: { filePath: string; code: string }) {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(root, filePath),
  });
  return (result?.messages ?? []).filter(
    (message) => message.ruleId === "checkstack/no-cross-domain-backend-imports",
  );
}

const OWN_FILE = "core/anomaly-backend/src/fixture.ts";

describe("checkstack/no-cross-domain-backend-imports", () => {
  it("flags a domain backend importing another domain backend", async () => {
    const messages = await lint({
      filePath: OWN_FILE,
      code: `import { healthCheckHooks } from "@checkstack/healthcheck-backend";\nexport const x = healthCheckHooks;\n`,
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain("healthcheck-backend-api");
  });

  it("flags subpath, multi-line, type-only, re-export and dynamic imports", async () => {
    const messages = await lint({
      filePath: OWN_FILE,
      code: [
        `import {\n  a,\n  b,\n} from "@checkstack/catalog-backend/src/thing";`,
        `import type { T } from "@checkstack/dashboards-backend";`,
        `export { c } from "@checkstack/incident-backend";`,
        `export * from "@checkstack/slo-backend";`,
        `export const lazy = () => import("@checkstack/maintenance-backend");`,
        `export const used = [a, b];`,
        `export type U = T;`,
      ].join("\n"),
    });
    expect(messages).toHaveLength(5);
  });

  it("flags a plugins/ backend (domain by location) importing a core domain backend", async () => {
    const messages = await lint({
      filePath: "plugins/healthcheck-http-backend/src/fixture.ts",
      code: `import { x } from "@checkstack/healthcheck-backend";\nexport const y = x;\n`,
    });
    expect(messages).toHaveLength(1);
  });

  it("allows platform backends, contract packages, *-common packages and foundation packages", async () => {
    const messages = await lint({
      filePath: OWN_FILE,
      code: [
        `import { a } from "@checkstack/auth-backend";`,
        `import { b } from "@checkstack/telemetry-backend";`,
        `import { c } from "@checkstack/healthcheck-backend-api";`,
        `import { d } from "@checkstack/catalog-backend-api";`,
        `import { e } from "@checkstack/healthcheck-common";`,
        `import { f } from "@checkstack/backend-api";`,
        `import { g } from "@checkstack/anomaly-backend";`,
        `export const used = [a, b, c, d, e, f, g];`,
      ].join("\n"),
    });
    expect(messages).toEqual([]);
  });

  it("does not restrict platform backends or domain frontends", async () => {
    const platform = await lint({
      filePath: "core/auth-backend/src/fixture.ts",
      code: `import { x } from "@checkstack/notification-backend";\nexport const y = x;\n`,
    });
    expect(platform).toEqual([]);
    const frontend = await lint({
      filePath: "core/anomaly-frontend/src/fixture.ts",
      code: `import { x } from "@checkstack/healthcheck-backend";\nexport const y = x;\n`,
    });
    expect(frontend).toEqual([]);
  });
});
