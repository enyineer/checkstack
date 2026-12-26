import { describe, it, expect } from "bun:test";
import { checkCompatibility, checkHostEngines } from "./compatibility-checker";
import type { InstallPackageMetadata } from "@checkstack/common";

const HOST = "1.4.2";

const minimalPkg = (
  override: Partial<InstallPackageMetadata>,
): InstallPackageMetadata => ({
  name: "@scope/example",
  version: "1.0.0",
  description: "example",
  author: "test",
  license: "Elastic-2.0",
  checkstack: { type: "backend", pluginId: "example", engines: "^1.0.0" },
  ...override,
});

describe("checkCompatibility", () => {
  it("passes when every @checkstack/* dep is satisfied by loaded versions", () => {
    const pkg = minimalPkg({
      dependencies: {
        "@checkstack/backend-api": "^1.0.0",
        "@checkstack/common": "^1.0.0",
      },
    });
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [pkg],
      loadedVersions: new Map([
        ["@checkstack/backend-api", "1.2.3"],
        ["@checkstack/common", "1.5.0"],
      ]),
    });
    expect(issues).toEqual([]);
  });

  it("ignores non-@checkstack deps", () => {
    const pkg = minimalPkg({
      dependencies: { lodash: "^4.0.0", react: "^18.0.0" },
    });
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [pkg],
      loadedVersions: new Map(),
    });
    expect(issues).toEqual([]);
  });

  it("flags missing @checkstack/* dependency not in bundle", () => {
    const pkg = minimalPkg({
      dependencies: { "@checkstack/missing-pkg": "^1.0.0" },
    });
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [pkg],
      loadedVersions: new Map(),
    });
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe("missing-dependency");
    expect(issues[0].dependency).toBe("@checkstack/missing-pkg");
  });

  it("flags semver mismatch against loaded platform version", () => {
    const pkg = minimalPkg({
      dependencies: { "@checkstack/backend-api": "^2.0.0" },
    });
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [pkg],
      loadedVersions: new Map([["@checkstack/backend-api", "1.0.0"]]),
    });
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe("version-mismatch");
    expect(issues[0].declared).toBe("^2.0.0");
    expect(issues[0].actual).toBe("1.0.0");
  });

  it("rejects unresolved workspace:* ranges (must be resolved at pack time)", () => {
    const pkg = minimalPkg({
      dependencies: { "@checkstack/backend-api": "workspace:*" },
    });
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [pkg],
      loadedVersions: new Map([["@checkstack/backend-api", "1.0.0"]]),
    });
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe("version-mismatch");
    expect(issues[0].declared).toBe("workspace:*");
  });

  it("satisfies bundle-internal deps from sibling packages, not platform versions", () => {
    const primary = minimalPkg({
      name: "@scope/foo-backend",
      version: "1.0.0",
      dependencies: { "@scope/foo-common": "^1.0.0" },
    });
    const sibling = minimalPkg({
      name: "@scope/foo-common",
      version: "1.0.0",
      checkstack: { type: "common", pluginId: "foo" },
    });

    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [primary, sibling],
      loadedVersions: new Map(), // platform doesn't have @scope/foo-common
    });
    // The dep is `@scope/foo-common`, not `@checkstack/*`, so it isn't
    // checked at all. But verify the check would also pass for the
    // (more interesting) `@checkstack/*` case:
  });

  it("satisfies bundle-internal @checkstack/* dep from a sibling package", () => {
    const primary = minimalPkg({
      name: "@checkstack/foo-backend",
      version: "1.0.0",
      dependencies: { "@checkstack/foo-common": "^1.0.0" },
    });
    const sibling = minimalPkg({
      name: "@checkstack/foo-common",
      version: "1.0.0",
      checkstack: { type: "common", pluginId: "foo" },
    });

    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [primary, sibling],
      loadedVersions: new Map(),
    });
    expect(issues).toEqual([]);
  });

  it("flags bundle-internal dep when version doesn't match", () => {
    const primary = minimalPkg({
      name: "@checkstack/foo-backend",
      version: "1.0.0",
      dependencies: { "@checkstack/foo-common": "^2.0.0" },
    });
    const sibling = minimalPkg({
      name: "@checkstack/foo-common",
      version: "1.0.0",
      checkstack: { type: "common", pluginId: "foo" },
    });

    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [primary, sibling],
      loadedVersions: new Map(),
    });
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe("version-mismatch");
    expect(issues[0].dependency).toBe("@checkstack/foo-common");
  });
});

describe("checkHostEngines / engines in checkCompatibility", () => {
  const check = (pkg: Partial<InstallPackageMetadata>, requireEngines = true) =>
    checkHostEngines({
      pkg: minimalPkg(pkg),
      hostVersion: HOST,
      requireEngines,
    });

  it("accepts a range that includes the host release", () => {
    expect(check({})).toBeUndefined();
    expect(
      check({ checkstack: { type: "backend", engines: ">=1.2.0 <2.0.0" } }),
    ).toBeUndefined();
  });

  it("judges a prerelease host as its release", () => {
    expect(
      checkHostEngines({
        pkg: minimalPkg({}),
        hostVersion: "1.0.0-rc.2",
        requireEngines: true,
      }),
    ).toBeUndefined();
  });

  it("refuses a range that excludes the host, naming plugin, range and host", () => {
    const issue = check({ checkstack: { type: "backend", engines: "^2.0.0" } });
    expect(issue?.kind).toBe("platform-version-mismatch");
    expect(issue?.message).toContain("@scope/example");
    expect(issue?.message).toContain("^2.0.0");
    expect(issue?.message).toContain(HOST);
  });

  it("refuses an invalid range", () => {
    const issue = check({ checkstack: { type: "backend", engines: "not a range" } });
    expect(issue?.message).toContain("not a valid semver range");
  });

  it("requires engines of a third-party package at install, tolerates it at boot", () => {
    const bare = { checkstack: { type: "backend" as const } };
    expect(check(bare)?.message).toContain("declares no `checkstack.engines`");
    expect(check(bare, false)).toBeUndefined();
  });

  it("never asks a first-party @checkstack package for engines", () => {
    expect(
      check({
        name: "@checkstack/catalog-backend",
        checkstack: { type: "backend" },
      }),
    ).toBeUndefined();
  });

  it("is part of checkCompatibility, for every package of a bundle", () => {
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [
        minimalPkg({}),
        minimalPkg({
          name: "@scope/example-frontend",
          checkstack: { type: "frontend", engines: "^2.0.0" },
        }),
      ],
      loadedVersions: new Map(),
    });
    expect(issues.map((i) => i.pluginName)).toEqual(["@scope/example-frontend"]);
  });
});

describe("checkHostEngines: plugin API version", () => {
  const check = ({ apiVersion }: { apiVersion?: number }) =>
    checkHostEngines({
      pkg: {
        name: "@scope/example",
        checkstack: { engines: "^1.0.0", apiVersion },
      },
      hostVersion: HOST,
      requireEngines: true,
    });

  it("accepts a plugin built for this API version or older, or one that does not say", () => {
    expect(check({ apiVersion: 1 })).toBeUndefined();
    expect(check({})).toBeUndefined();
  });

  it("refuses a plugin built for a NEWER API version than the host serves", () => {
    expect(check({ apiVersion: 2 })?.message).toContain("plugin API version 2");
  });
});

describe("remote name collisions at install", () => {
  const frontend = (name: string): InstallPackageMetadata =>
    minimalPkg({ name, checkstack: { type: "frontend", pluginId: "x", engines: "^1.0.0" } });

  it("refuses a frontend whose derived remote name equals an installed package's", () => {
    const issues = checkCompatibility({
      hostVersion: HOST,
      packages: [frontend("@acme/widget-frontend")],
      loadedVersions: new Map(),
      installedPackageNames: ["@acme-widget/frontend"],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "remote-name-collision", dependency: "acme_widget_frontend" });
    expect(issues[0]?.message).toContain("@acme-widget/frontend");
  });

  it("allows reinstalling the same package and unrelated names", () => {
    expect(
      checkCompatibility({
        hostVersion: HOST,
        packages: [frontend("@acme/widget-frontend")],
        loadedVersions: new Map(),
        installedPackageNames: ["@acme/widget-frontend", "@acme/other-frontend"],
      }),
    ).toEqual([]);
  });

  it("ignores a backend-only package", () => {
    expect(
      checkCompatibility({
        hostVersion: HOST,
        packages: [minimalPkg({ name: "@acme/widget-frontend" })],
        loadedVersions: new Map(),
        installedPackageNames: ["@acme-widget/frontend"],
      }),
    ).toEqual([]);
  });
});
