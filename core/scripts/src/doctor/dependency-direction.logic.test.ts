import { describe, expect, it } from "bun:test";

import {
  DOMAIN_PLUGINS,
  PLATFORM_PLUGINS,
  findClassificationConflicts,
  findContractViolations,
  findDependencyDirectionViolations,
  findDomainBackendViolations,
  findDomainFrontendViolations,
  findExternalPluginViolations,
  findFoundationViolations,
  findUnclassifiedPlugins,
  formatContractViolations,
  formatDependencyViolations,
  formatDomainBackendViolations,
  formatDomainFrontendViolations,
  formatFoundationViolations,
  FOUNDATION_PACKAGES,
  isContractPackage,
  pluginFlavour,
  pluginStem,
} from "./dependency-direction.logic";

describe("pluginStem", () => {
  it("extracts the plugin stem of common / backend / frontend packages", () => {
    expect(pluginStem({ name: "@checkstack/status-page-backend" })).toBe(
      "status-page",
    );
    expect(pluginStem({ name: "@checkstack/catalog-common" })).toBe("catalog");
    expect(pluginStem({ name: "@checkstack/ai-frontend" })).toBe("ai");
  });

  it("gives a contract package the stem and flavour of its plugin", () => {
    expect(pluginStem({ name: "@checkstack/catalog-backend-api" })).toBe(
      "catalog",
    );
    expect(pluginFlavour({ name: "@checkstack/catalog-backend-api" })).toBe(
      "backend-api",
    );
    expect(pluginFlavour({ name: "@checkstack/catalog-backend" })).toBe(
      "backend",
    );
    expect(isContractPackage({ name: "@checkstack/catalog-backend-api" })).toBe(
      true,
    );
    expect(isContractPackage({ name: "@checkstack/catalog-backend" })).toBe(
      false,
    );
  });

  it("does not mistake the foundation backend-api for a contract package", () => {
    expect(pluginStem({ name: "@checkstack/backend-api" })).toBeUndefined();
    expect(isContractPackage({ name: "@checkstack/backend-api" })).toBe(false);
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

  it("reports a core plugin stem neither list classifies", () => {
    expect(
      findUnclassifiedPlugins({ stems: ["a", "b", "c", "c"], platform: ["a"], domain: ["b"] }),
    ).toEqual(["c"]);
  });

  it("classifies every plugin under core/", () => {
    const stems = [...new Bun.Glob("core/*/package.json").scanSync({ cwd: `${import.meta.dir}/..` })]
      .map((file) => file.split("/")[1] ?? "")
      .flatMap((dir) => {
        const stem = pluginStem({ name: `@checkstack/${dir}` });
        return stem === undefined ? [] : [stem];
      });
    expect(findUnclassifiedPlugins({ stems })).toEqual([]);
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
    expect(text).toContain("architecture/dependency-direction/");
  });

  it("reports OK when clean", () => {
    expect(formatDependencyViolations({ violations: [] })).toBe(
      "Dependency direction OK.",
    );
  });
});

describe("findDomainFrontendViolations", () => {
  it("reports a domain frontend depending on another domain frontend", () => {
    expect(
      findDomainFrontendViolations({
        packages: [
          {
            name: "@checkstack/anomaly-frontend",
            dependencies: [
              "@checkstack/healthcheck-frontend",
              "@checkstack/healthcheck-common",
              "@checkstack/auth-frontend",
              "@checkstack/ui",
            ],
          },
          { name: "@checkstack/healthcheck-frontend", dependencies: [] },
        ],
      }),
    ).toEqual([
      {
        from: "@checkstack/anomaly-frontend",
        to: "@checkstack/healthcheck-frontend",
      },
    ]);
  });

  it("allows platform frontends and *-common packages of other domains", () => {
    expect(
      findDomainFrontendViolations({
        packages: [
          {
            name: "@checkstack/logstream-frontend",
            dependencies: [
              "@checkstack/telemetry-frontend",
              "@checkstack/catalog-common",
              "@checkstack/logstream-common",
            ],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("does not restrict platform frontends or backends", () => {
    expect(
      findDomainFrontendViolations({
        packages: [
          {
            name: "@checkstack/auth-frontend",
            dependencies: ["@checkstack/notification-frontend"],
          },
          {
            name: "@checkstack/slo-backend",
            dependencies: ["@checkstack/catalog-backend"],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("treats packages under plugins/ as domain by location", () => {
    expect(
      findDomainFrontendViolations({
        packages: [
          {
            name: "@checkstack/healthcheck-http-frontend",
            directory: "plugins/healthcheck-http-frontend",
            dependencies: ["@checkstack/catalog-frontend"],
          },
          {
            name: "@checkstack/catalog-frontend",
            directory: "core/catalog-frontend",
            dependencies: [],
          },
        ],
      }),
    ).toEqual([
      {
        from: "@checkstack/healthcheck-http-frontend",
        to: "@checkstack/catalog-frontend",
      },
    ]);
  });

  it("honours a custom domain list", () => {
    expect(
      findDomainFrontendViolations({
        packages: [{ name: "@checkstack/a-frontend", dependencies: ["@checkstack/b-frontend"] }],
        domain: ["a", "b"],
      }),
    ).toEqual([{ from: "@checkstack/a-frontend", to: "@checkstack/b-frontend" }]);
  });
});

describe("formatDomainFrontendViolations", () => {
  it("names the edge and the fix", () => {
    const text = formatDomainFrontendViolations({
      violations: [{ from: "@checkstack/a-frontend", to: "@checkstack/b-frontend" }],
    });
    expect(text).toContain("@checkstack/a-frontend -> @checkstack/b-frontend");
    expect(text).toContain("*-common");
    expect(text).toContain("slot");
  });

  it("reports OK when clean", () => {
    expect(formatDomainFrontendViolations({ violations: [] })).toBe(
      "Domain frontend isolation OK.",
    );
  });
});

describe("findDomainBackendViolations", () => {
  it("reports a domain backend depending on another domain backend", () => {
    expect(
      findDomainBackendViolations({
        packages: [
          {
            name: "@checkstack/slo-backend",
            dependencies: [
              "@checkstack/catalog-backend",
              "@checkstack/catalog-backend-api",
              "@checkstack/catalog-common",
              "@checkstack/auth-backend",
              "@checkstack/backend-api",
            ],
          },
          { name: "@checkstack/catalog-backend", dependencies: [] },
        ],
      }),
    ).toEqual([
      { from: "@checkstack/slo-backend", to: "@checkstack/catalog-backend" },
    ]);
  });

  it("allows contract packages, platform backends and *-common packages", () => {
    expect(
      findDomainBackendViolations({
        packages: [
          {
            name: "@checkstack/anomaly-backend",
            dependencies: [
              "@checkstack/healthcheck-backend-api",
              "@checkstack/catalog-backend-api",
              "@checkstack/healthcheck-common",
              "@checkstack/automation-backend",
            ],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("does not restrict platform backends or domain frontends", () => {
    expect(
      findDomainBackendViolations({
        packages: [
          {
            name: "@checkstack/auth-backend",
            dependencies: ["@checkstack/notification-backend"],
          },
          {
            name: "@checkstack/slo-frontend",
            dependencies: ["@checkstack/catalog-backend"],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("treats packages under plugins/ as domain by location", () => {
    expect(
      findDomainBackendViolations({
        packages: [
          {
            name: "@checkstack/collector-hardware-backend",
            directory: "plugins/collector-hardware-backend",
            dependencies: ["@checkstack/healthcheck-ssh-backend"],
          },
          {
            name: "@checkstack/healthcheck-ssh-backend",
            directory: "plugins/healthcheck-ssh-backend",
            dependencies: [],
          },
        ],
      }),
    ).toEqual([
      {
        from: "@checkstack/collector-hardware-backend",
        to: "@checkstack/healthcheck-ssh-backend",
      },
    ]);
  });

  it("names the edge and the fix", () => {
    const text = formatDomainBackendViolations({
      violations: [{ from: "@checkstack/a-backend", to: "@checkstack/b-backend" }],
    });
    expect(text).toContain("@checkstack/a-backend -> @checkstack/b-backend");
    expect(text).toContain("*-backend-api");
    expect(formatDomainBackendViolations({ violations: [] })).toBe(
      "Domain backend isolation OK.",
    );
  });
});

describe("findContractViolations", () => {
  it("reports a contract package depending on any backend or frontend", () => {
    expect(
      findContractViolations({
        packages: [
          {
            name: "@checkstack/catalog-backend-api",
            dependencies: [
              "@checkstack/catalog-backend",
              "@checkstack/auth-backend",
              "@checkstack/catalog-frontend",
              "@checkstack/backend-api",
              "@checkstack/catalog-common",
            ],
          },
        ],
      }),
    ).toEqual([
      {
        from: "@checkstack/catalog-backend-api",
        to: "@checkstack/auth-backend",
      },
      {
        from: "@checkstack/catalog-backend-api",
        to: "@checkstack/catalog-backend",
      },
      {
        from: "@checkstack/catalog-backend-api",
        to: "@checkstack/catalog-frontend",
      },
    ]);
  });

  it("allows backend-api, common and other contract packages", () => {
    expect(
      findContractViolations({
        packages: [
          {
            name: "@checkstack/slo-backend-api",
            dependencies: [
              "@checkstack/backend-api",
              "@checkstack/common",
              "@checkstack/slo-common",
              "@checkstack/catalog-backend-api",
            ],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("does not restrict backends depending on backends (other rules cover those)", () => {
    expect(
      findContractViolations({
        packages: [
          { name: "@checkstack/auth-backend", dependencies: ["@checkstack/queue-backend"] },
        ],
      }),
    ).toEqual([]);
  });

  it("names the edge and the fix", () => {
    const text = formatContractViolations({
      violations: [{ from: "@checkstack/a-backend-api", to: "@checkstack/a-backend" }],
    });
    expect(text).toContain("@checkstack/a-backend-api -> @checkstack/a-backend");
    expect(text).toContain("implementation-free");
    expect(formatContractViolations({ violations: [] })).toBe("Contract packages OK.");
  });
});

describe("platform -> domain, in the contract flavour", () => {
  it("flags a platform package depending on a domain contract package", () => {
    expect(
      findDependencyDirectionViolations({
        packages: [
          {
            name: "@checkstack/ai-backend",
            dependencies: ["@checkstack/healthcheck-backend-api"],
          },
        ],
      }),
    ).toEqual([
      {
        from: "@checkstack/ai-backend",
        to: "@checkstack/healthcheck-backend-api",
      },
    ]);
  });

  it("has no allow-list: a platform package may not depend on ANY catalog package", () => {
    expect(
      findDependencyDirectionViolations({
        packages: [
          {
            name: "@checkstack/problems-backend",
            dependencies: [
              "@checkstack/catalog-backend-api",
              "@checkstack/catalog-common",
              "@checkstack/catalog-backend",
            ],
          },
        ],
        platform: ["problems"],
      }),
    ).toEqual([
      {
        from: "@checkstack/problems-backend",
        to: "@checkstack/catalog-backend",
      },
      {
        from: "@checkstack/problems-backend",
        to: "@checkstack/catalog-backend-api",
      },
      {
        from: "@checkstack/problems-backend",
        to: "@checkstack/catalog-common",
      },
    ]);
  });
});

describe("findExternalPluginViolations: the three-package layout", () => {
  it("flags a backend or frontend depending on another plugin's backend or frontend", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          {
            name: "@acme/widget-backend",
            dependencies: ["@acme/gadget-backend", "@acme/gadget-common"],
          },
          {
            name: "@acme/widget-frontend",
            dependencies: ["@acme/gadget-frontend"],
          },
        ],
      }),
    ).toEqual([
      {
        from: "@acme/widget-backend",
        to: "@acme/gadget-backend",
        rule: "backend",
      },
      {
        from: "@acme/widget-frontend",
        to: "@acme/gadget-frontend",
        rule: "frontend",
      },
    ]);
  });

  it("allows depending on a third-party host plugin's -backend-api and -common", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          {
            name: "@acme/widget-backend",
            dependencies: ["@acme/host-backend-api", "@acme/host-common"],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("allows depending on a first-party platform backend", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          {
            name: "@acme/widget-backend",
            dependencies: ["@checkstack/integration-backend"],
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("findExternalPluginViolations: the single-package layout (checkstack.type plugin)", () => {
  const single = (overrides: {
    imports?: string[];
    dependencies?: string[];
  }) => ({
    name: "@acme/widget",
    type: "plugin",
    dependencies: overrides.dependencies ?? [],
    imports: overrides.imports ?? [],
  });

  it("flags importing another single-package plugin's backend or frontend part", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          single({
            imports: ["@acme/gadget/backend", "@acme/gadget/frontend"],
          }),
        ],
      }),
    ).toEqual([
      { from: "@acme/widget", to: "@acme/gadget/backend", rule: "backend" },
      { from: "@acme/widget", to: "@acme/gadget/frontend", rule: "frontend" },
    ]);
  });

  it("flags a deep import into a part like the part itself", () => {
    expect(
      findExternalPluginViolations({
        packages: [single({ imports: ["@acme/gadget/backend/service"] })],
      }),
    ).toEqual([
      { from: "@acme/widget", to: "@acme/gadget/backend/service", rule: "backend" },
    ]);
  });

  it("flags importing a three-package plugin's -backend, with or without a subpath", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          single({
            dependencies: ["@acme/gadget-backend"],
            imports: ["@acme/gadget-frontend/components"],
          }),
        ],
      }),
    ).toEqual([
      { from: "@acme/widget", to: "@acme/gadget-backend", rule: "backend" },
      {
        from: "@acme/widget",
        to: "@acme/gadget-frontend/components",
        rule: "frontend",
      },
    ]);
  });

  it("allows the plugin's own parts, a third-party host's -backend-api and any common part", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          single({
            dependencies: ["@acme/host-backend-api"],
            imports: [
              "@acme/widget/common",
              "@acme/widget/backend",
              "@acme/host-backend-api",
              "@acme/gadget/common",
              "@acme/host-common",
              "zod",
            ],
          }),
        ],
      }),
    ).toEqual([]);
  });

  it("allows a first-party platform backend and the foundation packages", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          single({
            imports: [
              "@checkstack/auth-backend",
              "@checkstack/backend-api",
              "@checkstack/frontend-api",
            ],
          }),
        ],
      }),
    ).toEqual([]);
  });

  it("does not guess a package without the type or an import to name a part", () => {
    // `@acme/widget` alone is no plugin part: a bare name is neither backend nor frontend.
    expect(
      findExternalPluginViolations({
        packages: [{ name: "@acme/widget", dependencies: ["@acme/gadget/backend"] }],
      }),
    ).toEqual([]);
    expect(
      findExternalPluginViolations({
        packages: [single({ dependencies: ["@acme/gadget"] })],
      }),
    ).toEqual([]);
  });

  it("holds a single-package plugin's own contract to the contract rule too", () => {
    expect(
      findExternalPluginViolations({
        packages: [
          {
            name: "@acme/host-backend-api",
            dependencies: ["@acme/gadget/backend", "@acme/gadget-backend"],
          },
        ],
      }),
    ).toEqual([
      {
        from: "@acme/host-backend-api",
        to: "@acme/gadget-backend",
        rule: "contract",
      },
      {
        from: "@acme/host-backend-api",
        to: "@acme/gadget/backend",
        rule: "contract",
      },
    ]);
  });
});
