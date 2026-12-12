import { beforeAll, describe, expect, it } from "bun:test";
import { githubProviderForm } from "@checkstack/gitops-common";

import type { GitOpsProviderType } from "./provider-types";
import {
  publicProviderConfig,
  resolveProviderConfig,
  serializeProviderConfig,
} from "./provider-config";

// A fixed, valid 32-byte master key so encrypt/decrypt work in this process.
const TEST_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
beforeAll(() => {
  process.env.ENCRYPTION_MASTER_KEY = TEST_KEY;
});

function typeWith(secretFields: readonly string[]): GitOpsProviderType {
  return {
    id: "test",
    label: "Test",
    configForm: githubProviderForm,
    scraper: { discoverFiles: async () => [] },
    secretFields,
  };
}

describe("provider JSON config", () => {
  it("stores extras and encrypts a type-specific secret", () => {
    const config = serializeProviderConfig({
      type: typeWith(["authToken", "webhookSecret"]),
      extra: { namespaces: ["default"], kinds: ["component"] },
      secrets: { webhookSecret: "s3cr3t" },
      existing: undefined,
    });
    expect(config.namespaces).toEqual(["default"]);
    expect(config.kinds).toEqual(["component"]);
    expect(typeof config.webhookSecret).toBe("string");
    expect(config.webhookSecret).not.toBe("s3cr3t");
  });

  it("never returns a secret field to a caller", () => {
    const type = typeWith(["authToken", "webhookSecret"]);
    const config = serializeProviderConfig({
      type,
      extra: { namespaces: ["default"] },
      secrets: { webhookSecret: "s3cr3t" },
      existing: undefined,
    });
    expect(publicProviderConfig({ type, config })).toEqual({ namespaces: ["default"] });
  });

  it("decrypts a secret field for a sync run and keeps plain fields", () => {
    const type = typeWith(["authToken", "webhookSecret"]);
    const config = serializeProviderConfig({
      type,
      extra: { namespaces: ["default"] },
      secrets: { webhookSecret: "s3cr3t" },
      existing: undefined,
    });
    expect(resolveProviderConfig({ type, config })).toEqual({
      namespaces: ["default"],
      webhookSecret: "s3cr3t",
    });
  });

  it("clears a secret field on an empty value and keeps it otherwise", () => {
    const type = typeWith(["authToken", "webhookSecret"]);
    const stored = serializeProviderConfig({
      type,
      extra: {},
      secrets: { webhookSecret: "s3cr3t" },
      existing: undefined,
    });
    // An update that omits the secret keeps the stored value.
    const kept = serializeProviderConfig({ type, extra: {}, secrets: {}, existing: stored });
    expect(resolveProviderConfig({ type, config: kept }).webhookSecret).toBe("s3cr3t");
    // An update with the empty string clears it.
    const cleared = serializeProviderConfig({
      type,
      extra: {},
      secrets: { webhookSecret: "" },
      existing: kept,
    });
    expect(publicProviderConfig({ type, config: cleared })).toEqual({});
  });

  it("tolerates a null config (existing providers migrate unchanged)", () => {
    const type = typeWith(["authToken"]);
    expect(publicProviderConfig({ type, config: null })).toEqual({});
    expect(resolveProviderConfig({ type, config: null })).toEqual({});
  });
});
