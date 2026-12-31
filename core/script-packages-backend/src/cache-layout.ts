import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/**
 * Map manifest entries to their on-disk Bun cache entry directory names.
 *
 * Bun extracts each package into `<cacheDir>/<name>@<version>@@@<n>` (the
 * `@@@<n>` suffix is an internal dedupe counter). A package of another
 * registry than npmjs has `@@<registry>` before that suffix, and a prerelease
 * or build version (`5.5.0-beta`) is named by its number and a hash. Neither
 * can be recomputed, so we list the cache and compare, reading the
 * `package.json` of an entry whose name does not say the version. Scoped
 * packages (`@scope/name`) live under a `@scope/` subdir in the cache.
 *
 * Since Bun 1.4, the cache also holds registry packument metadata as
 * `<hash>.npm` files at the cache root (binary `bun-npm-manifest-cache`
 * format, filename = deterministic hash of registry + package). Offline
 * installs resolve versions FROM those files - a cache with only extracted
 * entry dirs fails `bun install --offline` with "no cached manifest". Their
 * name cannot be recomputed (Bun-internal hash), so we DISCOVER the sidecar
 * for a package by content: the packument stores the package name verbatim.
 * A containment match can false-positive on similar names (`leftpad` vs
 * `leftpad-cli`); that only bloats a blob with an unused packument, never
 * breaks resolution.
 */

export interface CacheEntryLocation {
  /** The entry dir, relative to the cache dir. */
  relPath: string;
  /**
   * The name a host seeds it under: the one Bun looks for with the default
   * registry, whatever registry the package came from.
   */
  portableRelPath: string;
}

/** `<rest>@@<registry>@@@<n>`, the registry part only for a custom one. */
const ENTRY_NAME = /^(?<spec>.+?)(?:@@(?<registry>[^@]+))?(?<counter>@@@\d+)$/;

/** Bun shortens long registry host names in entry names. */
const HOST_LABEL_LENGTH = 24;

const PackageIdSchema = z.object({ name: z.string(), version: z.string() });

async function holdsPackage({
  dir,
  name,
  version,
}: {
  dir: string;
  name: string;
  version: string;
}): Promise<boolean> {
  try {
    const id = PackageIdSchema.parse(
      JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")),
    );
    return id.name === name && id.version === version;
  } catch {
    return false;
  }
}

/** The version in an entry name: Bun replaces a prerelease or build by a hash. */
function isHashedForm({
  spec,
  bare,
  version,
}: {
  spec: string;
  bare: string;
  version: string;
}): boolean {
  const core = version.split(/[-+]/, 1)[0];
  return core !== version && spec.startsWith(`${bare}@${core}`);
}

/**
 * Find the cache entry dir for `name@version`, preferring the one that came
 * from `registryUrl`. Returns undefined if the cache doesn't contain it.
 */
export async function findCacheEntry({
  cacheDir,
  name,
  version,
  registryUrl,
}: {
  cacheDir: string;
  name: string;
  version: string;
  registryUrl?: string;
}): Promise<CacheEntryLocation | undefined> {
  const slash = name.indexOf("/");
  const scope = name.startsWith("@") ? name.slice(0, slash) : "";
  const bare = scope ? name.slice(slash + 1) : name;
  const parent = path.join(cacheDir, scope);
  let names: string[];
  try {
    names = await readdir(parent);
  } catch {
    return;
  }

  const found: { entryName: string; registry: string; portable: string }[] = [];
  for (const entryName of names) {
    if (!entryName.startsWith(`${bare}@`)) continue;
    const groups = ENTRY_NAME.exec(entryName)?.groups;
    if (!groups) continue;
    const { spec, registry = "", counter } = groups;
    const matches =
      spec === `${bare}@${version}` ||
      (isHashedForm({ spec, bare, version }) &&
        (await holdsPackage({ dir: path.join(parent, entryName), name, version })));
    if (matches) {
      found.push({ entryName, registry, portable: `${spec}${counter}` });
    }
  }

  const host = registryUrl
    ? new URL(registryUrl).hostname.slice(0, HOST_LABEL_LENGTH)
    : undefined;
  const match =
    found.find(({ registry }) => host && registry.startsWith(host)) ??
    found.find(({ registry }) => registry === "") ??
    found[0];
  if (!match) return;
  return {
    relPath: path.join(scope, match.entryName),
    portableRelPath: path.join(scope, match.portable),
  };
}

/**
 * Find Bun's registry manifest-cache sidecar file(s) (`<hash>.npm` at the
 * cache root) whose packument mentions `name`. Needed so a published blob
 * can reconstruct an offline install on Bun >= 1.4 (see module doc). Returns
 * the sidecar FILENAMES relative to `cacheDir`; empty when the cache has no
 * matching sidecars (older Bun, or a package with none) - callers pack the
 * entry dir alone in that case, which stays correct on those Bun versions.
 */
export async function findManifestSidecars({
  cacheDir,
  name,
}: {
  cacheDir: string;
  name: string;
}): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(cacheDir);
  } catch {
    return [];
  }
  const sidecars = names.filter((n) => n.endsWith(".npm"));
  const matches: string[] = [];
  for (const sidecar of sidecars) {
    try {
      const bytes = await readFile(path.join(cacheDir, sidecar));
      // Latin-1 decode keeps every byte as-is, so ASCII substrings (package
      // names) survive in the binary packument format.
      if (new TextDecoder("latin1").decode(bytes).includes(name)) {
        matches.push(sidecar);
      }
    } catch {
      // A vanished/unreadable sidecar is not worth failing a resolve over.
    }
  }
  return matches;
}
