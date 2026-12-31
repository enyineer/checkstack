/**
 * Behavioral authorization of secrets in storage settings: the drift guard of
 * the handler-enforced check in `saveAdapterConfig` and `testAdapter`.
 */
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import {
  configString,
  secret,
  SECRET_CLEAR_SENTINEL,
  UNRESTRICTED_READ_SCOPE,
  Versioned,
  type ReadScope,
} from "@checkstack/common";
import {
  SECRET_USE_ACCESS_RULE_ID,
  type SecretReferencePrincipal,
} from "@checkstack/secrets-common";
import { defineStorageAdapter } from "@checkstack/storage-backend-api";
import { storageAccess } from "@checkstack/storage-common";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { z } from "zod";
import { decideSettingsSecretUse } from "@checkstack/secrets-backend-api";
import { createStorageRouter, type StorageRouterDeps } from "./router";
import { createHarness } from "./test-support/harness";
import {
  createMemoryStore,
  memoryAdapterId,
  memorySecrets,
} from "./test-support/memory";

const schema = z.object({
  endpoint: configString({ "x-destination": true }).optional(),
  bucket: z.string(),
  key: secret(),
  token: secret().optional(),
});

const MANAGE = storageAccess.manage.qualifiedId;
const manager: SecretReferencePrincipal = {
  type: "user",
  accessRules: [MANAGE],
};
const secretUser: SecretReferencePrincipal = {
  type: "user",
  accessRules: [MANAGE, SECRET_USE_ACCESS_RULE_ID],
};
const admin: SecretReferencePrincipal = { type: "user", accessRules: ["*"] };
const service: SecretReferencePrincipal = { type: "service" };
const NOTHING: ReadScope = { kind: "ids", ids: [] };

const REFERENCE = "${{ secrets.S3_KEY }}";
const stored = {
  endpoint: "https://minio.test:9000",
  bucket: "files",
  key: REFERENCE,
};

const decide = ({
  principal,
  incoming,
  before = stored,
  secretReadScope = UNRESTRICTED_READ_SCOPE,
}: {
  principal: SecretReferencePrincipal | undefined;
  incoming: Record<string, unknown>;
  before?: Record<string, unknown>;
  secretReadScope?: ReadScope;
}) =>
  decideSettingsSecretUse({
    principal,
    secretReadScope,
    schema,
    stored: before,
    incoming,
  });

describe("saved secrets and a changed address", () => {
  const moved = { endpoint: "https://other.test", bucket: "files" };

  it("asks a storage manager for the secret again, whether it is a reference or a typed value", async () => {
    for (const key of [REFERENCE, "typed"]) {
      const before = { ...stored, key };
      for (const principal of [manager, undefined]) {
        expect(await decide({ principal, before, incoming: moved })).toEqual({
          allowed: false,
          reason: "reenter",
          fields: ["key"],
        });
        // The AWS address applies once the endpoint is empty.
        expect(
          await decide({
            principal,
            before,
            incoming: { endpoint: "", bucket: "files", key: "" },
          }),
        ).toMatchObject({ reason: "reenter" });
      }
    }
    expect(
      await decide({
        principal: manager,
        incoming: { ...moved, key: REFERENCE },
      }),
    ).toMatchObject({ reason: "reenter" });
  });

  it("accepts a typed or cleared secret, also when it is the same value", async () => {
    const before = { ...stored, key: "typed", token: "old" };
    expect(
      await decide({
        principal: manager,
        before,
        incoming: { ...moved, key: "typed", token: SECRET_CLEAR_SENTINEL },
      }),
    ).toEqual({ allowed: true });
    expect(
      await decide({
        principal: manager,
        before,
        incoming: { ...moved, key: "typed" },
      }),
    ).toMatchObject({ fields: ["token"] });
  });

  it("lets a manager keep the secrets at the same address", async () => {
    expect(
      await decide({
        principal: manager,
        incoming: { endpoint: stored.endpoint, bucket: "other", key: "" },
      }),
    ).toEqual({ allowed: true });
  });

  it("lets a secret user, an admin and a service keep them at a new address", async () => {
    for (const principal of [secretUser, admin, service]) {
      expect(await decide({ principal, incoming: moved })).toEqual({
        allowed: true,
      });
    }
  });
});

describe("a newly named secret", () => {
  const incoming = { ...stored, key: "${{ secrets.OTHER }}" };

  it("needs the right to use secrets and to read this one", async () => {
    for (const principal of [manager, undefined]) {
      expect(await decide({ principal, incoming })).toMatchObject({
        reason: "forbidden",
        message: expect.stringContaining("OTHER"),
      });
    }
    for (const principal of [secretUser, admin, service]) {
      expect(await decide({ principal, incoming })).toEqual({ allowed: true });
    }
    expect(
      await decide({
        principal: secretUser,
        incoming,
        secretReadScope: NOTHING,
      }),
    ).toMatchObject({ reason: "unreadable" });
  });

  it("asks again when a known secret is used in another field", async () => {
    expect(
      await decide({
        principal: manager,
        incoming: { ...stored, token: REFERENCE },
      }),
    ).toEqual({ allowed: false, reason: "reenter", fields: ["token"] });
  });
});

describe("saveAdapterConfig and testAdapter", () => {
  const ID = memoryAdapterId({ id: "bucket" });

  async function setup({ accessRules }: { accessRules: string[] }) {
    const sent: Array<{ endpoint: string | undefined; key: string }> = [];
    const harness = createHarness({
      secrets: memorySecrets({ S3_KEY: "value", OTHER: "other" }),
      adapters: [
        defineStorageAdapter({
          id: ID,
          label: "Bucket",
          description: "",
          sizeClasses: ["small"],
          capabilities: {
            maxObjectBytes: null,
            supportsMultipart: false,
            sharedAcrossPods: "yes",
            defaultFor: [],
          },
          requirements: [],
          pros: [],
          cons: [],
          config: new Versioned({ version: 1, schema }),
          connect: ({ config }) => {
            sent.push({ endpoint: config.endpoint, key: config.key });
            return createMemoryStore().backend;
          },
        }),
      ],
    });
    await harness.configs.save({ adapterId: ID, input: stored });
    const unused = {} as Pick<
      StorageRouterDeps,
      "moves" | "gcState" | "reports" | "moveDeps" | "gcDeps"
    >;
    const router = createStorageRouter({
      ...unused,
      registry: harness.registry,
      configs: harness.configs,
      namespaces: harness.namespaces,
      index: harness.index,
      secrets: memorySecrets({ S3_KEY: "value", OTHER: "other" }),
      podId: "pod",
    });
    const context = createMockRpcContext({
      user: { type: "user", id: "u", accessRules },
    });
    const run = (config: Record<string, unknown>) => ({
      test: () =>
        call(router.testAdapter, { adapterId: ID, config }, { context }),
      save: () =>
        call(router.saveAdapterConfig, { adapterId: ID, config }, { context }),
    });
    return { run, sent, configs: harness.configs };
  }

  it("sends nothing and saves nothing for a caller who may not use the secret", async () => {
    const { run, sent, configs } = await setup({ accessRules: [MANAGE] });
    const redirect = run({ endpoint: "https://other.test", bucket: "files" });
    const named = run({ ...stored, key: "${{ secrets.OTHER }}" });
    for (const attempt of [redirect.test, redirect.save]) {
      await expect(attempt()).rejects.toMatchObject({
        code: "BAD_REQUEST",
        data: {
          code: "CONFIG_VALIDATION",
          issues: [{ path: ["key"], message: expect.any(String) }],
        },
      });
    }
    for (const attempt of [named.test, named.save]) {
      await expect(attempt()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(sent).toEqual([]);
    expect(await configs.load({ adapterId: ID })).toEqual(stored);
  });

  it("tests the saved address with the saved secret, and a new one with a typed key", async () => {
    const { run, sent } = await setup({ accessRules: [MANAGE] });
    const kept = run({ endpoint: stored.endpoint, bucket: "files", key: "" });
    expect(await kept.test()).toMatchObject({ ok: true });
    const typed = run({
      endpoint: "https://other.test",
      bucket: "files",
      key: "mine",
    });
    expect(await typed.test()).toMatchObject({ ok: true });
    expect(sent).toEqual([
      { endpoint: stored.endpoint, key: "value" },
      { endpoint: "https://other.test", key: "mine" },
    ]);
  });
});
