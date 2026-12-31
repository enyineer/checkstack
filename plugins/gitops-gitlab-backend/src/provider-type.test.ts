import { describe, expect, it } from "bun:test";
import { getConfigMeta } from "@checkstack/common";
import { gitlabProviderType } from "./provider-type";

describe("gitlab provider type", () => {
  it("declares its own icon, label and source link", () => {
    expect(gitlabProviderType.icon).toBe("Gitlab");
    expect(gitlabProviderType.label).toBe("GitLab");
    expect(
      gitlabProviderType.sourceUrl?.({
        baseUrl: null,
        target: "acme/infra",
        config: {},
        repository: "acme/infra",
        filePath: "a.yaml",
      }),
    ).toContain("acme/infra");
  });

  it("speaks the host's language in the form and marks the token secret", () => {
    const shape = gitlabProviderType.configForm.schema.shape;
    expect(String(getConfigMeta(shape.baseUrl)?.["x-placeholder"])).toContain(
      "/api/v",
    );
    expect(gitlabProviderType.configForm.toJsonSchema()).toHaveProperty(
      "properties.authToken.x-secret",
      true,
    );
  });
});
