import { describe, expect, it } from "bun:test";

import {
  BACKSTAGE_IMPORT_SECRET_FIELDS,
  backstageImportConfigSchema,
  backstageProviderName,
  isBackstageImportSecretField,
} from "./index";

const valid = {
  catalogUrl: "https://backstage.example.com",
  authToken: "token-value",
  namespaces: ["default"],
  kinds: ["component"],
};

describe("backstageImportConfigSchema", () => {
  it("accepts a minimal valid config and applies defaults", () => {
    const parsed = backstageImportConfigSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.createTeamPerOwnerGroup).toBe(true);
      expect(parsed.data.syncIntervalSeconds).toBe(300);
    }
  });

  it("rejects a missing or empty allow-list", () => {
    expect(backstageImportConfigSchema.safeParse({ ...valid, namespaces: [] }).success).toBe(false);
    expect(backstageImportConfigSchema.safeParse({ ...valid, kinds: [] }).success).toBe(false);
  });

  it("rejects an oversized allow-list", () => {
    expect(
      backstageImportConfigSchema.safeParse({
        ...valid,
        namespaces: Array.from({ length: 51 }, (_v, i) => `ns-${i}`),
      }).success,
    ).toBe(false);
  });

  it("rejects a non-URL catalog URL and an empty token", () => {
    expect(backstageImportConfigSchema.safeParse({ ...valid, catalogUrl: "not a url" }).success).toBe(false);
    expect(backstageImportConfigSchema.safeParse({ ...valid, authToken: "" }).success).toBe(false);
  });
});

describe("import secret fields", () => {
  it("marks authToken as a secret to encrypt", () => {
    expect(BACKSTAGE_IMPORT_SECRET_FIELDS).toContain("authToken");
    expect(isBackstageImportSecretField({ field: "authToken" })).toBe(true);
    expect(isBackstageImportSecretField({ field: "catalogUrl" })).toBe(false);
  });
});

describe("backstageProviderName", () => {
  it("uses the configured display name when present", () => {
    expect(
      backstageProviderName({
        config: { displayName: "Backstage (production)" },
        target: "https://backstage.example.com",
      }),
    ).toBe("Backstage (production)");
  });

  it("falls back to the catalog host, never the raw URL", () => {
    expect(
      backstageProviderName({
        config: {},
        target: "http://127.0.0.1:18712/abc",
      }),
    ).toBe("127.0.0.1:18712");
    expect(backstageProviderName({ config: null, target: "not a url" })).toBe("not a url");
  });
});
