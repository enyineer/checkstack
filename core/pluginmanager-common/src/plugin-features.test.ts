import { describe, expect, it } from "bun:test";
import {
  groupPackagesByFeature,
  pluginIdFromPackageName,
  pluginTitle,
  versionText,
  type FeaturePackage,
} from "./plugin-features";

const pkg = (over: Partial<FeaturePackage>): FeaturePackage => ({
  name: "@checkstack/ai-backend",
  version: "0.5.0",
  type: "backend",
  isUninstallable: false,
  ...over,
});

describe("plugin features", () => {
  it("maps a package name to its plugin id", () => {
    expect(pluginIdFromPackageName({ name: "@checkstack/healthcheck-http-backend" })).toBe(
      "healthcheck-http",
    );
    expect(pluginIdFromPackageName({ name: "@checkstack/ai-common" })).toBe("ai");
    expect(pluginIdFromPackageName({ name: "@acme/thing" })).toBe("@acme/thing");
  });

  it("groups backend, frontend and common under one titled feature", () => {
    const features = groupPackagesByFeature({
      packages: [
        pkg({}),
        pkg({ name: "@checkstack/ai-frontend", type: "frontend" }),
        pkg({ name: "@checkstack/auth-ldap-backend" }),
      ],
      titles: { ai: "AI assistant" },
      releaseVersion: "1.0.0",
    });
    expect(features.map((f) => f.title)).toEqual(["AI assistant", "Auth ldap"]);
    expect(features[0]?.packages).toHaveLength(2);
  });

  it("names a plugin by the id it declares, and never by its package", () => {
    const title = (over: Partial<Parameters<typeof pluginTitle>[0]>) =>
      pluginTitle({ packageName: "@acme/feeds-backend", titles: {}, ...over });
    expect(title({ declaredPluginId: "rss", titles: { rss: "RSS feeds" } })).toBe("RSS feeds");
    expect(title({ declaredPluginId: "acme-rss" })).toBe("Acme rss");
    expect(title({})).toBe("Feeds");
  });

  it("does not list an installed package under the name of a built-in plugin", () => {
    const features = groupPackagesByFeature({
      packages: [
        pkg({}),
        pkg({
          name: "@acme/helper-backend",
          isUninstallable: true,
          metadata: { checkstack: { pluginId: "ai" } },
        }),
      ],
      titles: { ai: "AI assistant" },
      releaseVersion: "1.0.0",
    });
    expect(features.map((f) => f.title)).toEqual(["AI assistant", "Helper"]);
    expect(new Set(features.map((f) => f.pluginId)).size).toBe(2);
  });
});

describe("the version of a plugin", () => {
  const versionsOf = (packages: FeaturePackage[]) => {
    const inOrder = (list: FeaturePackage[]) =>
      groupPackagesByFeature({ packages: list, titles: {}, releaseVersion: "1.0.0" })[0]?.version;
    return [inOrder(packages), inOrder(packages.toReversed())];
  };

  it("is the release for a built-in plugin, in any order of its packages", () => {
    expect(
      versionsOf([
        pkg({ version: "0.5.0" }),
        pkg({ name: "@checkstack/ai-common", type: "common", version: "0.0.0" }),
      ]),
    ).toEqual(["1.0.0", "1.0.0"]);
  });

  it("is the server package's for an installed plugin, in any order of its packages", () => {
    expect(
      versionsOf([
        pkg({ name: "@acme/x-frontend", type: "frontend", version: "3.0.0", isUninstallable: true }),
        pkg({ name: "@acme/x-backend", version: "2.1.0", isUninstallable: true }),
      ]),
    ).toEqual(["2.1.0", "2.1.0"]);
  });

  it("is absent instead of 0.0.0 or unknown", () => {
    for (const version of ["0.0.0", "", "unknown"]) {
      expect(versionsOf([pkg({ name: "@acme/x", version, isUninstallable: true })])).toEqual([
        undefined,
        undefined,
      ]);
      expect(versionText({ version })).toBeUndefined();
    }
    expect(versionText({ version: "1.2.0" })).toBe("v1.2.0");
  });
});
