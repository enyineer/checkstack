import { describe, expect, test } from "bun:test";
import {
  sha256Hex,
  type StorageService,
  type StoredObject,
} from "@checkstack/storage-backend-api";
import { BlobUnavailableError } from "./blob-hash";
import {
  createArchiveStorage,
  SCRIPT_PACKAGES_NAMESPACE,
} from "./blob-storage";

/** A StorageService over a Map, enough for the archive adapter. */
function fakeStorage() {
  const objects = new Map<string, Uint8Array>();
  const key = (sha256: string) => `${SCRIPT_PACKAGES_NAMESPACE}/${sha256}`;
  const stored = (sha256: string, bytes: Uint8Array): StoredObject => ({
    namespace: SCRIPT_PACKAGES_NAMESPACE,
    sha256,
    size: bytes.byteLength,
    contentType: "application/gzip",
    adapterId: "memory",
    createdAt: new Date(),
    lastUsedAt: new Date(),
  });
  const storage = {
    put: async ({ sha256, body }: { sha256: string; body: unknown }) => {
      const bytes = body as Uint8Array;
      objects.set(key(sha256), bytes);
      return stored(sha256, bytes);
    },
    head: async ({ sha256 }: { sha256: string }) => {
      const bytes = objects.get(key(sha256));
      return bytes ? stored(sha256, bytes) : undefined;
    },
    has: async ({ sha256 }: { sha256: string }) => objects.has(key(sha256)),
    getBytes: async ({ sha256 }: { sha256: string }) =>
      objects.get(key(sha256)),
  } as unknown as StorageService;
  return { storage, objects };
}

function fakeIndex(rows: Record<string, string> = {}) {
  const map = new Map(Object.entries(rows));
  return {
    sha256For: async (integrity: string) => map.get(integrity),
  } as never;
}

describe("archive storage", () => {
  test("publishes an archive under its SHA-256 and finds it by integrity", async () => {
    const { storage } = fakeStorage();
    const bytes = new Uint8Array([1, 2, 3]);
    const sha256 = sha256Hex({ bytes });
    const archives = createArchiveStorage({
      storage,
      blobIndex: fakeIndex({ "sha-a": sha256 }),
    });
    expect(
      await archives.publisher.find({ integrity: "sha-a" }),
    ).toBeUndefined();
    await archives.publisher.put({ sha256, bytes });
    expect(await archives.publisher.find({ integrity: "sha-a" })).toEqual({
      sha256,
      sizeBytes: 3,
    });
  });

  test("an index row whose archive was cleaned up is not 'found' (so it is re-published)", async () => {
    const { storage, objects } = fakeStorage();
    const bytes = new Uint8Array([4, 5]);
    const sha256 = sha256Hex({ bytes });
    const archives = createArchiveStorage({
      storage,
      blobIndex: fakeIndex({ "sha-b": sha256 }),
    });
    await archives.publisher.put({ sha256, bytes });
    objects.clear();
    expect(
      await archives.publisher.find({ integrity: "sha-b" }),
    ).toBeUndefined();
  });

  test("fetchBlob throws the typed unavailable error when the archive is missing", async () => {
    const { storage } = fakeStorage();
    const archives = createArchiveStorage({ storage, blobIndex: fakeIndex() });
    await expect(
      archives.fetchBlob({ integrity: "sha-x" }),
    ).rejects.toBeInstanceOf(BlobUnavailableError);
  });

  test("referenced archives come from the stamped hash, else from the index", async () => {
    const { storage } = fakeStorage();
    const archives = createArchiveStorage({
      storage,
      blobIndex: fakeIndex({ "sha-old": "f".repeat(64) }),
    });
    const referenced = await archives.referencedSha256({
      manifests: [
        [
          {
            name: "a",
            version: "1.0.0",
            integrity: "sha-new",
            blobSha256: "a".repeat(64),
          },
        ],
        [{ name: "b", version: "1.0.0", integrity: "sha-old" }],
        [{ name: "c", version: "1.0.0", integrity: "sha-unknown" }],
      ],
    });
    expect([...referenced].toSorted()).toEqual([
      "a".repeat(64),
      "f".repeat(64),
    ]);
  });
});
