import { z } from "zod";
import type { ManifestEntry } from "@checkstack/script-packages-common";
import { renderPackageJson } from "./lockfile";

/**
 * Read a Bun text lockfile (`bun.lock`).
 *
 * The lockfile is JSON with trailing commas. Its `packages` map holds, per
 * place in the tree, a tuple
 * `[ "<name>@<version>", <tarball url>, <meta>, <integrity> ]`.
 */

const DependencyMapSchema = z.record(z.string(), z.string());

const PackageMetaSchema = z.looseObject({
  dependencies: DependencyMapSchema.optional(),
  peerDependencies: DependencyMapSchema.optional(),
  optionalPeers: z.array(z.string()).optional(),
});

const BunLockSchema = z.looseObject({
  workspaces: z
    .looseObject({
      "": z
        .looseObject({ dependencies: DependencyMapSchema.optional() })
        .optional(),
    })
    .optional(),
  packages: z.record(z.string(), z.array(z.unknown())).optional(),
});

/** The tuple of a package that comes from an npm registry. */
const RegistryPackageSchema = z.tuple([
  z.string(),
  z.string(),
  PackageMetaSchema,
  z.string().regex(/^\w+-/),
]);

export interface LockedPackage {
  entry: ManifestEntry;
  /**
   * False when the package is only wanted as an optional dependency. Bun
   * leaves such a package out on a system it is not made for.
   */
  required: boolean;
}

export interface ReadBunLock {
  packages: LockedPackage[];
  /** The dependencies of the installed project itself. */
  dependencies: Record<string, string>;
  /**
   * The lockfile without tarball addresses, so that a host installs from its
   * cache whatever registry the packages came from.
   */
  portable: string;
}

/** Strip trailing commas so JSON.parse accepts Bun's lockfile. */
function stripTrailingCommas(text: string): string {
  return text.replaceAll(/,(\s*[}\]])/g, "$1");
}

/** Split a `name@version` spec, honoring scoped names (`@scope/name@v`). */
export function splitSpec(
  spec: string,
): { name: string; version: string } | undefined {
  const at = spec.lastIndexOf("@");
  if (at <= 0) return undefined;
  const name = spec.slice(0, at);
  const version = spec.slice(at + 1);
  if (name.length === 0 || version.length === 0) return undefined;
  return { name, version };
}

/** The package name at the end of a tree path (`a/@scope/b` -> `@scope/b`). */
function leafName(treePath: string): string {
  const parts = treePath.split("/");
  const scope = parts.at(-2);
  return scope?.startsWith("@")
    ? `${scope}/${parts.at(-1)}`
    : (parts.at(-1) ?? treePath);
}

/** Every name reachable without passing an optional dependency. */
function requiredNames({
  dependencies,
  packages,
}: {
  dependencies: Record<string, string>;
  packages: [string, unknown[]][];
}): ReadonlySet<string> {
  const wantedBy = new Map<string, string[]>();
  for (const [treePath, tuple] of packages) {
    const meta = tuple
      .map((part) => PackageMetaSchema.safeParse(part))
      .find((part) => part.success)?.data;
    const optionalPeers = new Set(meta?.optionalPeers);
    const name = leafName(treePath);
    wantedBy.set(name, [
      ...(wantedBy.get(name) ?? []),
      ...Object.keys(meta?.dependencies ?? {}),
      ...Object.keys(meta?.peerDependencies ?? {}).filter(
        (peer) => !optionalPeers.has(peer),
      ),
    ]);
  }
  const required = new Set<string>();
  const queue = Object.keys(dependencies);
  for (const name of queue) {
    if (required.has(name)) continue;
    required.add(name);
    queue.push(...(wantedBy.get(name) ?? []));
  }
  return required;
}

export function readBunLock(text: string): ReadBunLock {
  let json: unknown;
  try {
    json = JSON.parse(stripTrailingCommas(text));
  } catch {
    throw new Error("Failed to parse bun.lock: invalid lockfile format");
  }
  const lock = BunLockSchema.parse(json);
  const dependencies = lock.workspaces?.[""]?.dependencies ?? {};
  const treePackages = Object.entries(lock.packages ?? {});
  const required = requiredNames({ dependencies, packages: treePackages });

  const byIntegrity = new Map<string, LockedPackage>();
  const portablePackages: Record<string, unknown[]> = {};
  for (const [treePath, tuple] of treePackages) {
    const isRequired = required.has(leafName(treePath));
    const parsed = RegistryPackageSchema.safeParse(tuple);
    const spec = parsed.success ? splitSpec(parsed.data[0]) : undefined;
    if (!parsed.success || !spec) {
      if (isRequired) {
        throw new Error(
          `${leafName(treePath)} does not come from an npm registry (${JSON.stringify(tuple[0])}). Only packages from a registry can be installed.`,
        );
      }
      portablePackages[treePath] = tuple;
      continue;
    }
    const [id, , meta, integrity] = parsed.data;
    portablePackages[treePath] = [id, "", meta, integrity];
    const known = byIntegrity.get(integrity);
    byIntegrity.set(integrity, {
      entry: known?.entry ?? { ...spec, integrity },
      required: isRequired || known?.required === true,
    });
  }

  return {
    packages: [...byIntegrity.values()],
    dependencies,
    portable:
      JSON.stringify({ ...lock, packages: portablePackages }, null, 2) + "\n",
  };
}

/** The `package.json` a stored lockfile belongs to. */
export function lockedPackageJson(bunLock: string): string {
  return renderPackageJson(readBunLock(bunLock).dependencies);
}
