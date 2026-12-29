import { describe, expect, it } from "bun:test";
import { secret, Versioned } from "@checkstack/common";
import {
  defineStorageAdapter,
  type RegisteredStorageAdapter,
} from "@checkstack/storage-backend-api";
import { z } from "zod";
import { createStorageSecretReferenceContributor } from "./adapter-secrets";
import { probeAdapter } from "./probe";
import { resolveAdapterSecrets } from "./adapter-secrets";
import { createHarness, payload } from "./test-support/harness";
import {
  createMemoryStore,
  memoryAdapterId,
  memorySecrets,
} from "./test-support/memory";

const ID = memoryAdapterId({ id: "bucket" });

/** An adapter that records what it connects with. */
function setup(values: Record<string, string>) {
  const connected: string[] = [];
  const secrets = memorySecrets(values);
  const store = createMemoryStore();
  const adapter: RegisteredStorageAdapter = defineStorageAdapter({
    id: ID,
    label: "Bucket",
    description: "",
    sizeClasses: ["small"],
    capabilities: {
      maxObjectBytes: null,
      supportsMultipart: false,
      sharedAcrossPods: "yes",
      defaultFor: ["small"],
    },
    requirements: [],
    pros: [],
    cons: [],
    config: new Versioned({
      version: 1,
      schema: z.object({ name: z.string(), key: secret() }),
    }),
    connect: ({ config }) => {
      connected.push(config.key);
      return store.backend;
    },
  });
  const harness = createHarness({ adapters: [adapter], secrets });
  harness.service.registerNamespace({
    id: "storage-small",
    label: "Files",
    sizeClass: "small",
    description: "",
  });
  return { ...harness, adapter, connected, secrets };
}

const REFERENCE = { name: "files", key: "${{ secrets.S3_KEY }}" };

describe("secret references in storage settings", () => {
  it("connects with the secret's value, also after it was rotated", async () => {
    const values = { S3_KEY: "one" };
    const { configs, service, connected } = setup(values);
    await configs.save({ adapterId: ID, input: REFERENCE });
    const put = (text: string) => {
      const { sha256, size, bytes } = payload({ text });
      return service.put({
        namespace: "storage-small",
        sha256,
        size,
        body: bytes,
      });
    };
    await put("a");
    await put("b");
    values.S3_KEY = "two";
    await put("c");
    expect(connected).toEqual(["one", "two"]);
    // The reference is what stays stored.
    expect(await configs.load({ adapterId: ID })).toEqual(REFERENCE);
  });

  it("names a missing secret in the connection test and when storing", async () => {
    const { adapter, configs, secrets, connect, connected } = setup({});
    const result = await probeAdapter({
      adapter,
      config: () => resolveAdapterSecrets({ secrets, adapter, config: REFERENCE }),
      podId: "pod",
    });
    expect(result.ok).toBe(false);
    expect(result.steps).toEqual([
      expect.objectContaining({
        name: "connect",
        ok: false,
        message: expect.stringContaining("S3_KEY"),
      }),
    ]);
    await configs.save({ adapterId: ID, input: REFERENCE });
    const error = await connect({ adapterId: ID }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toMatchObject({
      cause: { message: expect.stringContaining("S3_KEY") },
    });
    expect(connected).toEqual([]);
  });

  it("reports the reference to the secrets page, never a typed value", async () => {
    const { registry, configs } = setup({});
    const contributor = createStorageSecretReferenceContributor({
      registry,
      configs,
    });
    await configs.save({ adapterId: ID, input: { name: "files", key: "typed" } });
    expect(await contributor.listReferences({})).toEqual([]);
    await configs.save({ adapterId: ID, input: REFERENCE });
    expect(await contributor.listReferences({ secretNames: ["OTHER"] })).toEqual(
      [],
    );
    expect(await contributor.listReferences({ secretNames: ["S3_KEY"] })).toEqual(
      [
        {
          secretName: "S3_KEY",
          objectType: "storage.adapter",
          objectId: ID,
          objectName: "Bucket",
          href: `/settings/storage/adapter/${ID}`,
          fieldPath: "key",
        },
      ],
    );
  });
});
