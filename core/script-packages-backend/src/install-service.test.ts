import { describe, expect, test } from "bun:test";
import type { ManifestEntry } from "@checkstack/script-packages-common";
import {
  performInstall,
  type BlobIndex,
  type BlobPublisher,
  type Resolver,
  type ResolvedPackage,
} from "./install-service";
import { computeLockfileHash } from "./lockfile";
import { blobSha256 } from "./blob-hash";

function resolved(entry: ManifestEntry, blobLen: number): ResolvedPackage {
  return { entry, blob: new Uint8Array(blobLen) };
}

function fakeResolver(packages: ResolvedPackage[]): Resolver {
  return { resolve: async () => packages };
}

function fakeBlobStore(seed: string[] = []): {
  store: BlobPublisher;
  puts: string[];
  bytes: Map<string, Uint8Array>;
} {
  const present = new Set(seed);
  const puts: string[] = [];
  const bytes = new Map<string, Uint8Array>(
    seed.map((s) => [s, new Uint8Array(100)]),
  );
  return {
    puts,
    bytes,
    store: {
      id: "postgres",
      has: async ({ integrity }) => present.has(integrity),
      get: async ({ integrity }) => bytes.get(integrity),
      put: async ({ integrity, bytes: data }) => {
        present.add(integrity);
        bytes.set(integrity, data);
        puts.push(integrity);
      },
    },
  };
}

function fakeIndex(): { index: BlobIndex; records: string[] } {
  const records: string[] = [];
  return {
    records,
    index: {
      record: async ({ integrity }) => {
        records.push(integrity);
      },
    },
  };
}

const a: ManifestEntry = { name: "a", version: "1.0.0", integrity: "sha-a" };
const b: ManifestEntry = { name: "b", version: "2.0.0", integrity: "sha-b" };

describe("performInstall", () => {
  test("publishes all blobs on a fresh store and records the index", async () => {
    const { store, puts } = fakeBlobStore();
    const { index, records } = fakeIndex();
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([resolved(a, 100), resolved(b, 200)]),
      blobStore: store,
      blobIndex: index,
    });
    expect(puts.sort()).toEqual(["sha-a", "sha-b"]);
    expect(records.sort()).toEqual(["sha-a", "sha-b"]);
    expect(res.totalSizeBytes).toBe(300);
    expect(res.manifest).toHaveLength(2);
    expect(res.lockfileHash).toBe(computeLockfileHash([a, b]));
    expect(res.publishedIntegrities.sort()).toEqual(["sha-a", "sha-b"]);
  });

  test("skips publishing blobs already in the store (delta), still in the manifest", async () => {
    const { store, puts } = fakeBlobStore(["sha-a"]);
    const { index, records } = fakeIndex();
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([resolved(a, 100), resolved(b, 200)]),
      blobStore: store,
      blobIndex: index,
    });
    expect(puts).toEqual(["sha-b"]); // only the new one
    expect(records).toEqual(["sha-b"]);
    expect(res.manifest).toHaveLength(2); // both still in the manifest
    expect(res.totalSizeBytes).toBe(300);
    expect(res.publishedIntegrities).toEqual(["sha-b"]);
  });

  test("empty allowlist yields an empty, deterministic manifest", async () => {
    const { store } = fakeBlobStore();
    const { index } = fakeIndex();
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([]),
      blobStore: store,
      blobIndex: index,
    });
    expect(res.manifest).toEqual([]);
    expect(res.totalSizeBytes).toBe(0);
    expect(res.lockfileHash).toBe(computeLockfileHash([]));
  });

  test("stamps blobSha256 from the STORED blob when it is already present (rebuilt archive bytes differ)", async () => {
    const { store, puts, bytes } = fakeBlobStore();
    const stored = new Uint8Array([1, 2, 3]);
    bytes.set("sha-a", stored);
    // `has` must see it too.
    await store.put({ integrity: "sha-a", bytes: stored });
    puts.length = 0;
    const { index } = fakeIndex();
    // Fresh rebuild of the same package: different archive bytes (tar mtimes).
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([
        { entry: a, blob: new Uint8Array([9, 9, 9, 9]) },
      ]),
      blobStore: store,
      blobIndex: index,
    });
    expect(puts).toEqual([]); // never overwritten
    expect(res.manifest[0]?.blobSha256).toBe(blobSha256(stored));
    expect(res.totalSizeBytes).toBe(stored.byteLength);
  });

  test("re-publishes when the store claims the blob but cannot return it", async () => {
    const { store, puts, bytes } = fakeBlobStore(["sha-a"]);
    bytes.delete("sha-a");
    const { index } = fakeIndex();
    const fresh = new Uint8Array([9, 9]);
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([{ entry: a, blob: fresh }]),
      blobStore: store,
      blobIndex: index,
    });
    expect(puts).toEqual(["sha-a"]);
    expect(res.manifest[0]?.blobSha256).toBe(blobSha256(fresh));
  });
});
