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
  return { resolve: async () => ({ packages, bunLock: null }) };
}

/**
 * A publisher over a fake archive store keyed by SHA-256, plus the
 * integrity -> SHA-256 index the real one reads (`seed` = integrities that were
 * published earlier, holding 100 bytes each).
 */
function fakeBlobStore(seed: string[] = []): {
  store: BlobPublisher;
  /** The SHA-256 of every archive stored, in order. */
  puts: string[];
  archives: Map<string, Uint8Array>;
  published: Map<string, string>;
} {
  const archives = new Map<string, Uint8Array>();
  const published = new Map<string, string>();
  const puts: string[] = [];
  for (const integrity of seed) {
    const bytes = new Uint8Array(100).fill(integrity.length);
    archives.set(blobSha256(bytes), bytes);
    published.set(integrity, blobSha256(bytes));
  }
  return {
    puts,
    archives,
    published,
    store: {
      find: async ({ integrity }) => {
        const sha256 = published.get(integrity);
        const stored = sha256 ? archives.get(sha256) : undefined;
        return sha256 && stored
          ? { sha256, sizeBytes: stored.byteLength }
          : undefined;
      },
      put: async ({ sha256, bytes }) => {
        archives.set(sha256, bytes);
        puts.push(sha256);
      },
    },
  };
}

function fakeIndex({ published }: { published?: Map<string, string> } = {}): {
  index: BlobIndex;
  records: string[];
} {
  const records: string[] = [];
  return {
    records,
    index: {
      record: async ({ integrity, sha256 }) => {
        records.push(integrity);
        published?.set(integrity, sha256);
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
    expect(puts).toHaveLength(2);
    expect(records.sort()).toEqual(["sha-a", "sha-b"]);
    expect(res.totalSizeBytes).toBe(300);
    expect(res.manifest).toHaveLength(2);
    expect(res.lockfileHash).toBe(computeLockfileHash([a, b]));
    expect(res.publishedIntegrities.sort()).toEqual(["sha-a", "sha-b"]);
  });

  test("skips publishing archives the storage already holds (delta), still in the manifest", async () => {
    const { store, puts } = fakeBlobStore(["sha-a"]);
    const { index, records } = fakeIndex();
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([resolved(a, 100), resolved(b, 200)]),
      blobStore: store,
      blobIndex: index,
    });
    expect(puts).toHaveLength(1); // only the new one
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

  test("stamps blobSha256 from the STORED archive when it is already present (rebuilt archive bytes differ)", async () => {
    const { store, puts, archives, published } = fakeBlobStore();
    const stored = new Uint8Array([1, 2, 3]);
    archives.set(blobSha256(stored), stored);
    published.set("sha-a", blobSha256(stored));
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

  test("re-publishes when the index remembers an archive the storage no longer holds", async () => {
    const { store, puts, archives, published } = fakeBlobStore(["sha-a"]);
    // The clean-up removed it: the index row is stale.
    archives.clear();
    const { index } = fakeIndex({ published });
    const fresh = new Uint8Array([9, 9]);
    const res = await performInstall({
      packages: [],
      ignoreScripts: true,
      resolver: fakeResolver([{ entry: a, blob: fresh }]),
      blobStore: store,
      blobIndex: index,
    });
    expect(puts).toEqual([blobSha256(fresh)]);
    expect(res.manifest[0]?.blobSha256).toBe(blobSha256(fresh));
    expect(published.get("sha-a")).toBe(blobSha256(fresh));
  });
});
