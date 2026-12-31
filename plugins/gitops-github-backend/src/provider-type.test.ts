import { describe, expect, it } from "bun:test";
import { getConfigMeta } from "@checkstack/common";
import { githubProviderType } from "./provider-type";

describe("github provider type", () => {
  it("declares its own icon, label and source link", () => {
    expect(githubProviderType.icon).toBe("Github");
    expect(githubProviderType.label).toBe("GitHub");
    expect(
      githubProviderType.sourceUrl?.({
        baseUrl: null,
        target: "acme/infra",
        config: {},
        repository: "acme/infra",
        filePath: "a.yaml",
      }),
    ).toContain("acme/infra");
  });

  it("speaks the host's language in the form and marks the token secret", () => {
    const shape = githubProviderType.configForm.schema.shape;
    expect(String(getConfigMeta(shape.baseUrl)?.["x-placeholder"])).toContain(
      "/api/v",
    );
    expect(githubProviderType.configForm.toJsonSchema()).toHaveProperty(
      "properties.authToken.x-secret",
      true,
    );
  });
});
