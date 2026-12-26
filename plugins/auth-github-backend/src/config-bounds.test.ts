import { describe, it, expect } from "bun:test";
import { enforceConfigBounds } from "@checkstack/backend-api";
import { isSecretSchema } from "@checkstack/common";
import { githubConfigV2 } from "./index";

describe("github config bounds", () => {
  it("accepts an empty config and a normal client id and secret", () => {
    expect(githubConfigV2.safeParse({}).success).toBe(true);
    expect(
      githubConfigV2.safeParse({ clientId: "id", clientSecret: "secret" })
        .success,
    ).toBe(true);
  });

  it("rejects an oversized client id or secret", () => {
    expect(
      githubConfigV2.safeParse({ clientId: "x".repeat(513) }).success,
    ).toBe(false);
    expect(
      githubConfigV2.safeParse({ clientSecret: "x".repeat(1025) }).success,
    ).toBe(false);
  });

  it("keeps both fields secret after bounding", () => {
    expect(isSecretSchema(githubConfigV2.shape.clientId)).toBe(true);
    expect(isSecretSchema(githubConfigV2.shape.clientSecret)).toBe(true);
  });

  it("passes the registration-time bounds audit", () => {
    expect(() =>
      enforceConfigBounds({ label: "auth strategy github", schema: githubConfigV2 }),
    ).not.toThrow();
  });
});
