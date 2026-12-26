import {
  installPackageMetadataSchema,
  pluginBundleManifestSchema,
  type InstallPackageMetadata,
  type PluginBundleManifest,
} from "@checkstack/common";
import { gunzipSync } from "node:zlib";
import { PluginInstallError } from "./plugin-install-error";

// Import tar lazily (only when readTarEntries is actually invoked) so the
// module loads after Bun's test-preload mock chain has settled; in production
// this adds one async resolve on first use.
async function getTarEntries(): Promise<typeof import("tar").entries> {
  const mod = await import("tar");
  return mod.entries;
}

/**
 * Maximum size we'll accept for a plugin (or bundle) tarball.
 * Mirrors `PluginArtifactStore.maxArtifactSize` — the artifact store
 * authoritatively enforces; this is a quick rejection before bytes hit DB.
 */
export const MAX_TARBALL_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

/**
 * Upper bound on the UNCOMPRESSED size of a gzipped tarball. Caps a small
 * compression bomb: `gunzipSync` stops and throws once the output would
 * exceed this, so it can never expand without bound.
 */
export const MAX_UNCOMPRESSED_TARBALL_BYTES = 4 * MAX_TARBALL_SIZE_BYTES;

/** True when the bytes start with the gzip magic number (1f 8b). */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1F && bytes[1] === 0x8B;
}

/**
 * Gunzip with Node's zlib under a hard output cap. We do NOT let `tar`
 * decompress: its gzip codec uses the web `DecompressionStream`, whose
 * `writable` Bun intermittently returns without `getWriter`, failing the
 * read with "getWriter is not a function" depending on what ran earlier in
 * the process.
 */
export function gunzipCapped(bytes: Uint8Array): Uint8Array {
  try {
    return new Uint8Array(
      gunzipSync(bytes, { maxOutputLength: MAX_UNCOMPRESSED_TARBALL_BYTES }),
    );
  } catch (error) {
    if (
      error instanceof RangeError ||
      (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE"
    ) {
      throw new PluginInstallError(
        "PAYLOAD_TOO_LARGE",
        `Tarball expands beyond the maximum uncompressed size of ${MAX_UNCOMPRESSED_TARBALL_BYTES} bytes`,
      );
    }
    throw error;
  }
}

const TAR_PREFIX = "package/"; // npm pack always wraps content in `package/`

/**
 * Read all entries from a tarball into memory. Each entry is `{ path, bytes }`
 * with the leading `package/` (or other npm-pack prefix) preserved. Used by
 * the bundle resolver to walk a bundle's `bundle.json` + nested per-package
 * tarballs.
 */
export async function readTarEntries(
  tarball: Uint8Array,
): Promise<Array<{ path: string; bytes: Uint8Array }>> {
  if (tarball.byteLength > MAX_TARBALL_SIZE_BYTES) {
    throw new PluginInstallError(
      "PAYLOAD_TOO_LARGE",
      `Tarball exceeds maximum size: ${tarball.byteLength} > ${MAX_TARBALL_SIZE_BYTES} bytes`,
    );
  }

  const result: Array<{ path: string; bytes: Uint8Array }> = [];
  const entries = await getTarEntries();

  // Decompress ourselves (see `gunzipCapped`); `tar` then only parses a
  // plain archive.
  const plain = isGzip(tarball) ? gunzipCapped(tarball) : tarball;
  for await (const entry of entries(plain, { strict: false })) {
    if (entry.type !== "File" && entry.type !== "OldFile") continue;
    result.push({ path: entry.path, bytes: await entry.bytes() });
  }

  return result;
}

/**
 * Extract `package/package.json` from a single-package npm-style tarball
 * and validate it against `installPackageMetadataSchema`.
 */
export async function extractPackageJson(
  tarball: Uint8Array,
): Promise<InstallPackageMetadata> {
  const entries = await readTarEntries(tarball);

  const pkgEntry = entries.find(
    (e) => e.path === `${TAR_PREFIX}package.json`,
  );

  if (!pkgEntry) {
    throw new PluginInstallError(
      "VALIDATION_FAILED",
      `Tarball does not contain a 'package/package.json' entry. ` +
        "Pack the plugin with `bun run pack`.",
    );
  }

  const text = new TextDecoder().decode(pkgEntry.bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new PluginInstallError(
      "VALIDATION_FAILED",
      "Failed to parse package.json from tarball. Pack the plugin with `bun run pack`.",
      undefined,
      { cause: error },
    );
  }

  const result = installPackageMetadataSchema.safeParse(parsed);
  if (!result.success) {
    throw new PluginInstallError(
      "VALIDATION_FAILED",
      `Tarball package.json failed validation: ${result.error.message}`,
    );
  }
  return result.data;
}

/**
 * If the tarball is a `--bundle`-mode outer tarball (contains `bundle.json`
 * at the root, plus nested `packages/*.tgz`), return the manifest + sibling
 * tarballs. Returns `undefined` for plain single-package tarballs.
 */
export async function tryExtractBundle(tarball: Uint8Array): Promise<
  | {
      manifest: PluginBundleManifest;
      siblings: Array<{ tarball: Uint8Array; packageJson: InstallPackageMetadata }>;
    }
  | undefined
> {
  const entries = await readTarEntries(tarball);
  const manifestEntry = entries.find((e) => e.path === "bundle.json");
  if (!manifestEntry) return undefined;

  const manifestText = new TextDecoder().decode(manifestEntry.bytes);
  let manifestParsed: unknown;
  try {
    manifestParsed = JSON.parse(manifestText);
  } catch (error) {
    throw new PluginInstallError(
      "VALIDATION_FAILED",
      "Failed to parse bundle.json. Pack the plugin with `bun run pack -- --bundle`.",
      undefined,
      { cause: error },
    );
  }
  const manifestResult = pluginBundleManifestSchema.safeParse(manifestParsed);
  if (!manifestResult.success) {
    throw new PluginInstallError(
      "VALIDATION_FAILED",
      `bundle.json failed validation: ${manifestResult.error.message}`,
    );
  }

  const manifest = manifestResult.data;
  const siblings: Array<{
    tarball: Uint8Array;
    packageJson: InstallPackageMetadata;
  }> = [];

  for (const pkg of manifest.packages) {
    const entry = entries.find((e) => e.path === pkg.tarball);
    if (!entry) {
      throw new PluginInstallError(
      "VALIDATION_FAILED",
        `Bundle manifest references '${pkg.tarball}' but it's not present in the tarball`,
      );
    }
    const packageJson = await extractPackageJson(entry.bytes);
    if (packageJson.name !== pkg.name) {
      throw new PluginInstallError(
      "VALIDATION_FAILED",
        `Bundle manifest claims '${pkg.name}' for ${pkg.tarball} but tarball contains '${packageJson.name}'`,
      );
    }
    siblings.push({ tarball: entry.bytes, packageJson });
  }

  return { manifest, siblings };
}
