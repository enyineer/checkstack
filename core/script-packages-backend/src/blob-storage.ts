import type { StorageService } from "@checkstack/storage-backend-api";
import type { ManifestEntry } from "@checkstack/script-packages-common";
import { BlobUnavailableError } from "./blob-hash";
import type { BlobPublisher } from "./install-service";
import type { createBlobIndexStore } from "./stores";

/** The Storage platform namespace of every package archive. PERSISTED, never rename. */
export const SCRIPT_PACKAGES_NAMESPACE = "script-packages";

/** The largest single archive read into memory (the size cap blocks installs well below it). */
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

const CONTENT_TYPE = "application/gzip";

type BlobIndexStore = ReturnType<typeof createBlobIndexStore>;

/**
 * The script-packages view of the Storage platform: publish an archive, find
 * the one already published for an `integrity`, read it back, and say which
 * archives a set of manifests still needs (what the clean-up must keep).
 */
export function createArchiveStorage({
  storage,
  blobIndex,
}: {
  storage: StorageService;
  blobIndex: BlobIndexStore;
}) {
  const publisher: BlobPublisher = {
    async find({ integrity }) {
      const sha256 = await blobIndex.sha256For(integrity);
      if (!sha256) return;
      const stored = await storage.head({
        namespace: SCRIPT_PACKAGES_NAMESPACE,
        sha256,
      });
      if (!stored) return;
      // The index row is not proof: the object may have been cleaned up.
      if (
        !(await storage.has({ namespace: SCRIPT_PACKAGES_NAMESPACE, sha256 }))
      ) {
        return;
      }
      return { sha256, sizeBytes: stored.size };
    },
    async put({ sha256, bytes }) {
      await storage.put({
        namespace: SCRIPT_PACKAGES_NAMESPACE,
        sha256,
        size: bytes.byteLength,
        contentType: CONTENT_TYPE,
        body: bytes,
      });
    },
  };

  return {
    publisher,

    /**
     * The archive bytes of `integrity`, read through the index. Throws
     * {@link BlobUnavailableError} when it is not in storage, so reconcile can
     * self-heal by re-installing.
     */
    async fetchBlob({ integrity }: { integrity: string }): Promise<Uint8Array> {
      const sha256 = await blobIndex.sha256For(integrity);
      const bytes = sha256
        ? await storage.getBytes({
            namespace: SCRIPT_PACKAGES_NAMESPACE,
            sha256,
            maxBytes: MAX_ARCHIVE_BYTES,
          })
        : undefined;
      if (!bytes) throw new BlobUnavailableError({ integrity });
      return bytes;
    },

    /** The archive bytes of `integrity`, or undefined (the satellite download path). */
    async findBlob({
      integrity,
    }: {
      integrity: string;
    }): Promise<Uint8Array | undefined> {
      const sha256 = await blobIndex.sha256For(integrity);
      if (!sha256) return undefined;
      return storage.getBytes({
        namespace: SCRIPT_PACKAGES_NAMESPACE,
        sha256,
        maxBytes: MAX_ARCHIVE_BYTES,
      });
    },

    /**
     * The SHA-256 of every archive the given manifests reference: the stamped
     * `blobSha256`, or (for entries older than the stamp) the index's.
     */
    async referencedSha256({
      manifests,
    }: {
      manifests: readonly (readonly ManifestEntry[])[];
    }): Promise<Set<string>> {
      const out = new Set<string>();
      for (const manifest of manifests) {
        for (const entry of manifest) {
          const sha256 =
            entry.blobSha256 ?? (await blobIndex.sha256For(entry.integrity));
          if (sha256) out.add(sha256);
        }
      }
      return out;
    },
  };
}
export type ArchiveStorage = ReturnType<typeof createArchiveStorage>;
