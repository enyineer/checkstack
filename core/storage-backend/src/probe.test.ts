import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import {
  bytesToStream,
  streamToBytes,
  type RegisteredStorageAdapter,
  type StorageBackend,
} from "@checkstack/storage-backend-api";
import { probeAdapter } from "./probe";

type PutArgs = Parameters<StorageBackend["put"]>[0];
type LocationArgs = Parameters<StorageBackend["delete"]>[0];

function memoryBackend({
  failPut = false,
}: { failPut?: boolean } = {}): StorageBackend {
  const objects = new Map<string, Uint8Array>();
  const key = ({ namespace, sha256 }: LocationArgs) => `${namespace}/${sha256}`;
  return {
    put: async (args: PutArgs) => {
      if (failPut) throw new Error("AccessDenied");
      objects.set(
        key(args),
        await streamToBytes({ stream: args.body, maxBytes: 1024 * 1024 }),
      );
    },
    get: async (args: LocationArgs) => {
      const bytes = objects.get(key(args));
      return bytes
        ? {
            stream: bytesToStream({ bytes }),
            size: bytes.byteLength,
            contentType: "x",
          }
        : undefined;
    },
    head: async () => undefined,
    delete: async (args: LocationArgs) => void objects.delete(key(args)),
  } as unknown as StorageBackend;
}

function adapterOf({
  connect,
}: {
  connect: RegisteredStorageAdapter["connect"];
}): RegisteredStorageAdapter {
  return {
    id: "test.mem",
    label: "Memory",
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
    config: new Versioned({ version: 1, schema: z.object({}) }),
    connect,
  } as unknown as RegisteredStorageAdapter;
}

describe("probeAdapter", () => {
  it("passes with the common ok/message/durationMs fields plus its steps", async () => {
    const result = await probeAdapter({
      adapter: adapterOf({ connect: async () => memoryBackend() }),
      config: async () => ({}),
      podId: "pod-a",
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("compared");
    expect(typeof result.durationMs).toBe("number");
    expect(result.details).toBeUndefined();
    expect(result.steps.map((step) => step.name)).toEqual([
      "connect",
      "write",
      "read",
      "verify",
      "delete",
    ]);
  });

  it("reports the failed step in message and details", async () => {
    const result = await probeAdapter({
      adapter: adapterOf({
        connect: async () => memoryBackend({ failPut: true }),
      }),
      config: async () => ({}),
      podId: "pod-a",
    });
    expect(result).toMatchObject({
      ok: false,
      message: "Could not write a file: AccessDenied",
      details: "write: AccessDenied",
    });
    expect(typeof result.durationMs).toBe("number");
  });

  it("turns a connect error into a failed result", async () => {
    const result = await probeAdapter({
      adapter: adapterOf({
        connect: async () => {
          throw new Error("bad credentials");
        },
      }),
      config: async () => ({}),
      podId: "pod-a",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("bad credentials");
    expect(result.steps).toHaveLength(1);
  });

  it("words a system code and keeps it under details", async () => {
    const result = await probeAdapter({
      adapter: adapterOf({
        connect: async () => {
          throw new Error("getaddrinfo ENOTFOUND s3.example.com");
        },
      }),
      config: async () => ({}),
      podId: "pod-a",
    });
    expect(result.message).toBe(
      'Could not connect: Could not resolve host "s3.example.com".',
    );
    expect(result.steps[0]?.message).toBe('Could not resolve host "s3.example.com".');
    expect(result.details).toBe("connect: getaddrinfo ENOTFOUND s3.example.com");
  });

  it("closes the probe's own connection when it is done", async () => {
    let closed = 0;
    const result = await probeAdapter({
      adapter: adapterOf({
        connect: async () => ({
          ...memoryBackend(),
          close: () => void (closed += 1),
        }),
      }),
      config: async () => ({}),
      podId: "pod-a",
    });
    expect(result.ok).toBe(true);
    expect(closed).toBe(1);
  });
});
