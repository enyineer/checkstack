import { describe, expect, it } from "bun:test";

import {
  DOMAIN_PLUGINS,
  PLATFORM_PLUGINS,
  findClassificationConflicts,
  findDependencyDirectionViolations,
  formatDependencyViolations,
  pluginStem,
} from "./check-dependency-direction.logic.ts";

describe("pluginStem", () => {
  it("extracts the plugin stem of common / backend / frontend packages", () => {
    expect(pluginStem({ name: "@checkstack/status-page-backend" })).toBe(
      "status-page",
    );
    expect(pluginStem({ name: "@checkstack/catalog-common" })).toBe("catalog");
    expect(pluginStem({ name: "@checkstack/ai-frontend" })).toBe("ai");
  });

  it("ignores bare packages and non-checkstack names", () => {
    expect(pluginStem({ name: "@checkstack/satellite" })).toBeUndefined();
    expect(pluginStem({ name: "zod" })).toBeUndefined();
  });
});

describe("findDependencyDirectionViolations", () => {
  it("reports a platform package depending on a domain package, in any flavour", () => {
    const violations = findDependencyDirectionViolations({
      packages: [
        {
          name: "@checkstack/ai-backend",
          dependencies: ["@checkstack/catalog-common", "@checkstack/common"],
        },
        {
          name: "@checkstack/auth-frontend",
          dependencies: ["@checkstack/healthcheck-backend"],
        },
      ],
    });
    expect(violations).toEqual([
      { from: "@checkstack/ai-backend", to: "@checkstack/catalog-common" },
      {
        from: "@checkstack/auth-frontend",
        to: "@checkstack/healthcheck-backend",
      },
    ]);
  });

  it("allows domain -> platform and platform -> platform", () => {
    expect(
      findDependencyDirectionViolations({
        packages: [
          {
            name: "@checkstack/catalog-backend",
            dependencies: ["@checkstack/ai-backend", "@checkstack/triage-common"],
          },
          {
            name: "@checkstack/ai-backend",
            dependencies: ["@checkstack/triage-common"],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("does not treat the bare satellite agent as platform", () => {
    expect(
      findDependencyDirectionViolations({
        packages: [
          {
            name: "@checkstack/satellite",
            dependencies: ["@checkstack/healthcheck-common"],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("honours custom platform / domain lists", () => {
    expect(
      findDependencyDirectionViolations({
        packages: [{ name: "@checkstack/foo-backend", dependencies: ["@checkstack/bar-common"] }],
        platform: ["foo"],
        domain: ["bar"],
      }),
    ).toEqual([{ from: "@checkstack/foo-backend", to: "@checkstack/bar-common" }]);
  });
});

describe("classification", () => {
  it("never claims a plugin for both layers", () => {
    expect(findClassificationConflicts()).toEqual([]);
    expect(
      findClassificationConflicts({ platform: ["a", "b"], domain: ["b"] }),
    ).toEqual(["b"]);
  });

  it("covers the platform plugins named by the dependency rule", () => {
    for (const name of ["auth", "automation", "ai", "integration", "command", "status-page"]) {
      expect(PLATFORM_PLUGINS).toContain(name);
    }
    expect(DOMAIN_PLUGINS).toContain("catalog");
  });
});

describe("formatDependencyViolations", () => {
  it("summarises violations and points at the rule", () => {
    const text = formatDependencyViolations({
      violations: [{ from: "@checkstack/a-backend", to: "@checkstack/b-common" }],
    });
    expect(text).toContain("@checkstack/a-backend -> @checkstack/b-common");
    expect(text).toContain("dependencies.md");
  });

  it("reports OK when clean", () => {
    expect(formatDependencyViolations({ violations: [] })).toBe(
      "Dependency direction OK.",
    );
  });
});
