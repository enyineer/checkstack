import type {
  ManifestEntry,
  PackageSpec,
} from "@checkstack/script-packages-common";
import { computeLockfileHash } from "./lockfile";
import { blobSha256 } from "./blob-hash";

/**
 * Orchestrates a single install: resolve the pinned allowlist into a
 * manifest, publish any new content-addressed blobs to the active blob
 * store, and return the manifest + lockfile hash + total size.
 *
 * The registry-facing parts (writing package.json/.npmrc, running
 * `bun install`, parsing the lockfile, archiving cache entries) are
 * injected as a {@link Resolver} so this orchestration is fully
 * unit-testable without a network or a Bun subprocess. The concrete
 * resolver lives alongside the reconciler (it shares the cache-archive
 * logic).
 */

export interface ResolvedPackage {
  entry: ManifestEntry;
  /** Compressed, content-addressed blob bytes for this package. */
  blob: Uint8Array;
}

export interface Resolution {
  packages: ResolvedPackage[];
  /** The portable `bun.lock` hosts install from; null without packages. */
  bunLock: string | null;
}

export interface Resolver {
  /**
   * Run the registry-facing resolve+install for the enabled allowlist and
   * return the resolved packages (manifest entry + blob per package).
   */
  resolve(input: {
    packages: PackageSpec[];
    ignoreScripts: boolean;
  }): Promise<Resolution>;
}

/**
 * What the installer needs of the Storage platform: whether the archive for an
 * `integrity` is already published, and a way to publish a new one. The
 * archive is addressed by the SHA-256 of its bytes (not by `integrity`, which
 * hashes the npm tarball), and lives in the `script-packages` namespace.
 */
export interface BlobPublisher {
  /**
   * The archive already published for `integrity` (its SHA-256 and size), when
   * the platform storage still holds it. Undefined when it was never published
   * or has since been removed.
   */
  find(input: {
    integrity: string;
  }): Promise<{ sha256: string; sizeBytes: number } | undefined>;
  /** Publish an archive under its SHA-256. Idempotent. */
  put(input: { sha256: string; bytes: Uint8Array }): Promise<void>;
}

/** Records a published archive in the integrity -> SHA-256 index. */
export interface BlobIndex {
  record(input: {
    integrity: string;
    name: string;
    version: string;
    sha256: string;
    sizeBytes: number;
  }): Promise<void>;
}

export interface InstallResult {
  lockfileHash: string;
  manifest: ManifestEntry[];
  /** The `bun.lock` hosts install from; null without packages. */
  bunLock: string | null;
  totalSizeBytes: number;
  /** Integrities that were newly published (not already in the store). */
  publishedIntegrities: string[];
}

/**
 * Perform the resolve + publish step. Idempotent at the blob level: an archive
 * the storage already holds for an `integrity` is not re-published. Total size
 * is the sum of the archive sizes - the figure the size guardrail checks.
 */
export async function performInstall({
  packages,
  ignoreScripts,
  resolver,
  blobStore,
  blobIndex,
}: {
  packages: PackageSpec[];
  ignoreScripts: boolean;
  resolver: Resolver;
  blobStore: BlobPublisher;
  blobIndex: BlobIndex;
}): Promise<InstallResult> {
  const { packages: resolved, bunLock } = await resolver.resolve({
    packages,
    ignoreScripts,
  });

  const manifest: ManifestEntry[] = [];
  const publishedIntegrities: string[] = [];
  let totalSizeBytes = 0;

  for (const { entry, blob: freshBlob } of resolved) {
    // The archive is NOT byte-deterministic (tar embeds mtimes), so a rebuild
    // of an already-published `integrity` differs from the stored bytes. The
    // storage is content-addressed and never overwritten, so the archive hosts
    // will actually fetch is the STORED one: stamp ITS hash (and size) in the
    // manifest, never the fresh rebuild's, or every host fails the transport
    // integrity check on reconcile.
    const stored = await blobStore.find({ integrity: entry.integrity });
    if (stored) {
      manifest.push({ ...entry, blobSha256: stored.sha256 });
      totalSizeBytes += stored.sizeBytes;
      continue;
    }

    // Stamp the distributed-blob hash so every host can verify the transported
    // bytes before extraction (the SRI `integrity` hashes the npm tarball, not
    // our archive).
    const sha256 = blobSha256(freshBlob);
    manifest.push({ ...entry, blobSha256: sha256 });
    totalSizeBytes += freshBlob.byteLength;
    await blobStore.put({ sha256, bytes: freshBlob });
    await blobIndex.record({
      integrity: entry.integrity,
      name: entry.name,
      version: entry.version,
      sha256,
      sizeBytes: freshBlob.byteLength,
    });
    publishedIntegrities.push(entry.integrity);
  }

  return {
    lockfileHash: computeLockfileHash(manifest, bunLock),
    manifest,
    bunLock,
    totalSizeBytes,
    publishedIntegrities,
  };
}
