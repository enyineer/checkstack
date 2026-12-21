import { describe, expect, it } from "bun:test";
import {
  groupPackagesByFeature,
  pluginIdFromPackageName,
  pluginOriginLabel,
} from "./plugin-features";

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
        { name: "@checkstack/ai-backend", version: "0.0.0" },
        { name: "@checkstack/ai-frontend", version: "0.0.0" },
        { name: "@checkstack/auth-ldap-backend", version: "0.0.0" },
      ],
      titles: { ai: "AI assistant" },
    });
    expect(features.map((f) => f.title)).toEqual(["AI assistant", "Auth ldap"]);
    expect(features[0]?.packages).toHaveLength(2);
  });

  it("never returns a title that starts with a scope marker", () => {
    const [feature] = groupPackagesByFeature({
      packages: [{ name: "@checkstack/slo-backend", version: "1.0.0" }],
      titles: {},
    });
    expect(feature?.title.startsWith("@")).toBe(false);
    expect(feature?.title).toBe("Slo");
  });

  it("labels the origin in words", () => {
    expect(pluginOriginLabel({ installedByYou: false })).toBe("Built in");
    expect(pluginOriginLabel({ installedByYou: true })).toBe("Installed by you");
  });
});
