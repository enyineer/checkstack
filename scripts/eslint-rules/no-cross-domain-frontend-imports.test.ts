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
    (message) => message.ruleId === "checkstack/no-cross-domain-frontend-imports",
  );
}

const RULE_FILE = "core/anomaly-frontend/src/fixture.tsx";

describe("checkstack/no-cross-domain-frontend-imports", () => {
  it("flags a domain frontend importing another domain frontend", async () => {
    const messages = await lint({
      filePath: RULE_FILE,
      code: `import { sectionAnchor } from "@checkstack/healthcheck-frontend";\nexport const x = sectionAnchor;\n`,
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain("healthcheck-common");
  });

  it("flags subpath, multi-line, type-only, re-export and dynamic imports", async () => {
    const messages = await lint({
      filePath: RULE_FILE,
      code: [
        `import {\n  a,\n  b,\n} from "@checkstack/catalog-frontend/src/thing";`,
        `import type { T } from "@checkstack/dashboard-frontend";`,
        `export { c } from "@checkstack/incident-frontend";`,
        `export * from "@checkstack/slo-frontend";`,
        `export const lazy = () => import("@checkstack/maintenance-frontend");`,
        `export const used = [a, b];`,
        `export type U = T;`,
      ].join("\n"),
    });
    expect(messages).toHaveLength(5);
  });

  it("flags a plugins/ frontend (domain by location) importing a core domain frontend", async () => {
    const messages = await lint({
      filePath: "plugins/healthcheck-http-frontend/src/fixture.tsx",
      code: `import { x } from "@checkstack/healthcheck-frontend";\nexport const y = x;\n`,
    });
    expect(messages).toHaveLength(1);
  });

  it("allows platform frontends, *-common packages, frontend-api and ui", async () => {
    const messages = await lint({
      filePath: RULE_FILE,
      code: [
        `import { a } from "@checkstack/auth-frontend";`,
        `import { b } from "@checkstack/telemetry-frontend";`,
        `import { c } from "@checkstack/healthcheck-common";`,
        `import { d } from "@checkstack/frontend-api";`,
        `import { e } from "@checkstack/ui";`,
        `import { f } from "@checkstack/anomaly-frontend";`,
        `export const used = [a, b, c, d, e, f];`,
      ].join("\n"),
    });
    expect(messages).toEqual([]);
  });

  it("does not restrict platform frontends", async () => {
    const messages = await lint({
      filePath: "core/auth-frontend/src/fixture.tsx",
      code: `import { x } from "@checkstack/notification-frontend";\nexport const y = x;\n`,
    });
    expect(messages).toEqual([]);
  });
});
