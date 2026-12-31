import { beforeAll, describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned, defineForm, field, migrationChain } from "@checkstack/common";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import {
  currentConfigVersion,
  migrateStoredConfig,
  publicProviderConfig,
  resolveProviderConfig,
  serializeProviderConfig,
} from "./provider-config";
import { secretFieldsOf } from "./provider-types";

// A fixed, valid 32-byte master key so encrypt/decrypt work in this process.
const TEST_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
beforeAll(() => {
  process.env.ENCRYPTION_MASTER_KEY = TEST_KEY;
});

/** A type whose form marks exactly the named fields secret. */
function typeWith(secretFields: readonly string[]): GitOpsProviderType {
  const secret = (name: string) =>
    field.secret({ label: name }).max(4096).optional();
  const shape: Record<string, z.ZodType> = {
    target: field.text({ label: "Target" }).min(1),
  };
  for (const name of secretFields) shape[name] = secret(name);
  return {
    id: "test",
    label: "Test",
    configForm: defineForm(z.object(shape)),
    scraper: { discoverFiles: async () => ({ files: [], unread: [] }) },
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

  it("derives the secret fields from the form, never from a second list", () => {
    expect(secretFieldsOf({ type: typeWith(["authToken", "webhookSecret"]) }).toSorted()).toEqual([
      "authToken",
      "webhookSecret",
    ]);
    expect(secretFieldsOf({ type: typeWith([]) })).toEqual([]);
  });
});

describe("versioned stored config", () => {
  const withVersions = (): GitOpsProviderType => {
    const base = typeWith([]);
    return {
      ...base,
      config: new Versioned({
        version: 2,
        schema: z.object({ namespaces: z.array(z.string()) }),
        migrations: migrationChain<{ namespace: string }>().step({
          fromVersion: 1,
          toVersion: 2,
          description: "namespace -> namespaces",
          migrate: ({ namespace }) => ({ namespaces: [namespace] }),
        }),
      }),
    };
  };

  it("writes rows at the type's current version", () => {
    expect(currentConfigVersion({ type: withVersions() })).toBe(2);
    expect(currentConfigVersion({ type: typeWith([]) })).toBe(1);
  });

  it("carries a row written at an older version forward on read", async () => {
    const migrated = await migrateStoredConfig({
      type: withVersions(),
      config: { namespace: "default" },
      version: 1,
    });
    expect(migrated).toEqual({ namespaces: ["default"] });
  });

  it("leaves a current row and a type without storedConfig untouched", async () => {
    const current = { namespaces: ["a"] };
    expect(await migrateStoredConfig({ type: withVersions(), config: current, version: 2 })).toBe(current);
    expect(await migrateStoredConfig({ type: typeWith([]), config: current, version: 1 })).toBe(current);
  });
});
