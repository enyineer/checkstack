/**
 * Pure logic of the storage guards (see `scripts/storage-guards.test.ts`).
 *
 * Big files never go into Postgres, and every feature keeps its files in the
 * Storage platform instead of inventing a blob store of its own. These checks
 * make that structural:
 *
 * 1. {@link findPostgresBlobStorage}: no source outside the Postgres storage
 *    adapter writes blobs to Postgres (large objects, `bytea` columns, or
 *    base64 text columns).
 * 2. {@link findOwnBlobStores}: no package defines its own blob-store
 *    contract or extension point.
 * 3. {@link findAdapterDependencyViolations}: storage adapter plugins depend
 *    on the contract package (`storage-backend-api`) only, and the platform
 *    packages never depend on an adapter.
 * 4. {@link findLargeClassAdapterViolations}: no adapter that cannot hold
 *    large files (the Postgres adapter, or any adapter with a small per-object
 *    cap) claims the `large` size class.
 */

export interface SourceFile {
  /** Repo-relative path, forward slashes. */
  path: string;
  content: string;
}

export interface Violation {
  path: string;
  line?: number;
  message: string;
}

/** The only package allowed to write blobs to Postgres (the adapter itself). */
export const POSTGRES_ADAPTER_DIRECTORY = "plugins/storage-postgres-backend/";

/**
 * Files that mention base64 in a schema for a reason other than feature data.
 * Every entry names why; an entry here is a reviewed exception, not a default.
 */
export const BASE64_SCHEMA_ALLOWLIST: Readonly<Record<string, string>> = {
  "core/backend/src/schema.ts":
    "plugin_artifacts: the plugin manager's own installer artifacts (code packages), not feature data",
};

const LARGE_OBJECT_SQL =
  /\blo_(?:import|export|create|creat|open|unlink|put|get|from_bytea|lseek|write|read)\b|\bpg_largeobject\b|\bloread\s*\(|\blowrite\s*\(/i;
const BYTEA_COLUMN =
  /dataType\s*:\s*\(\)\s*=>\s*["']bytea["']|\bbytea\s*\(\s*["'`]/;

function lines(content: string): string[] {
  return content.split("\n");
}

const isTestFile = (path: string) =>
  /\.(?:test|it\.test|stories)\.tsx?$/.test(path) ||
  path.includes("/test-support/");

/** Blobs written to Postgres anywhere but the Postgres storage adapter. */
export function findPostgresBlobStorage({
  files,
}: {
  files: readonly SourceFile[];
}): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    if (file.path.startsWith(POSTGRES_ADAPTER_DIRECTORY)) continue;
    if (isTestFile(file.path) || file.path.includes("/drizzle/")) continue;
    for (const [index, text] of lines(file.content).entries()) {
      if (LARGE_OBJECT_SQL.test(text)) {
        violations.push({
          path: file.path,
          line: index + 1,
          message:
            "uses Postgres large objects; store files with the Storage platform (storageServiceRef) instead",
        });
      }
      if (BYTEA_COLUMN.test(text)) {
        violations.push({
          path: file.path,
          line: index + 1,
          message:
            "declares a bytea column; store files with the Storage platform (storageServiceRef) instead",
        });
      }
      if (
        /(?:^|\/)schema\.ts$/.test(file.path) &&
        /base64/i.test(text) &&
        BASE64_SCHEMA_ALLOWLIST[file.path] === undefined
      ) {
        violations.push({
          path: file.path,
          line: index + 1,
          message:
            "keeps base64-encoded bytes in a Postgres column; store files with the Storage platform (storageServiceRef) instead",
        });
      }
    }
  }
  return violations;
}

const OWN_BLOB_STORE_PATTERNS: readonly RegExp[] = [
  /createExtensionPoint[^;]*["'`][^"'`]*blob[^"'`]*["'`]/i,
  /\b(?:interface|type|class)\s+\w*BlobStore\w*\b/,
  /\bblobStoreExtensionPoint\b/,
];

/** A package defining its own blob store instead of using the Storage platform. */
export function findOwnBlobStores({
  files,
}: {
  files: readonly SourceFile[];
}): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    if (isTestFile(file.path)) continue;
    if (/(?:^|\/)blob-store[^/]*\.ts$/.test(file.path)) {
      violations.push({
        path: file.path,
        message: "is a blob-store module; use the Storage platform instead",
      });
    }
    for (const [index, text] of lines(file.content).entries()) {
      if (OWN_BLOB_STORE_PATTERNS.some((pattern) => pattern.test(text))) {
        violations.push({
          path: file.path,
          line: index + 1,
          message:
            "defines its own blob store / extension point; implement a storage adapter or use storageServiceRef",
        });
      }
    }
  }
  return violations;
}

export interface PackageNode {
  name: string;
  directory: string;
  /** Every `@checkstack/*` dependency (dependencies, devDependencies, peer). */
  dependencies: readonly string[];
}

const ADAPTER_DIRECTORY = /^plugins\/storage-[a-z0-9-]+-backend$/;
const ADAPTER_CONTRACT = "@checkstack/storage-backend-api";
/** The contract packages: the adapter interface, and the shared types and limits. */
const ADAPTER_CONTRACTS = new Set([ADAPTER_CONTRACT, "@checkstack/storage-common"]);
/** The platform packages: they must stay ignorant of every adapter. */
const PLATFORM_PACKAGES = new Set([
  "@checkstack/storage-common",
  "@checkstack/storage-backend-api",
  "@checkstack/storage-backend",
  "@checkstack/storage-frontend",
]);

/**
 * Adapters depend on the contract packages only; the platform never depends on an
 * adapter. (Dev-only test helpers such as `test-utils-backend` are fine.)
 */
export function findAdapterDependencyViolations({
  packages,
}: {
  packages: readonly PackageNode[];
}): Violation[] {
  const violations: Violation[] = [];
  const adapterNames = new Set(
    packages
      .filter((pkg) => ADAPTER_DIRECTORY.test(pkg.directory))
      .map((pkg) => pkg.name),
  );
  for (const pkg of packages) {
    const isAdapter = adapterNames.has(pkg.name);
    if (isAdapter) {
      if (!pkg.dependencies.includes(ADAPTER_CONTRACT)) {
        violations.push({
          path: `${pkg.directory}/package.json`,
          message: `adapter ${pkg.name} must depend on ${ADAPTER_CONTRACT}`,
        });
      }
      for (const dependency of pkg.dependencies) {
        const isStoragePackage =
          PLATFORM_PACKAGES.has(dependency) || adapterNames.has(dependency);
        if (isStoragePackage && !ADAPTER_CONTRACTS.has(dependency)) {
          violations.push({
            path: `${pkg.directory}/package.json`,
            message: `adapter ${pkg.name} depends on ${dependency}; adapters depend on ${[...ADAPTER_CONTRACTS].join(" and ")} only`,
          });
        }
      }
    } else if (PLATFORM_PACKAGES.has(pkg.name)) {
      for (const dependency of pkg.dependencies) {
        if (adapterNames.has(dependency)) {
          violations.push({
            path: `${pkg.directory}/package.json`,
            message: `${pkg.name} depends on the adapter ${dependency}; the platform stays ignorant of adapters`,
          });
        }
      }
    }
  }
  return violations;
}

/** What the large-class guard needs to know of an adapter. */
export interface AdapterFacts {
  id: string;
  sizeClasses: readonly string[];
  maxObjectBytes: number | null;
}

/** An adapter below this per-object cap is not a home for large files. */
export const LARGE_CLASS_MIN_OBJECT_BYTES = 1024 * 1024 * 1024;

/** No adapter that cannot hold large files may claim the large size class. */
export function findLargeClassAdapterViolations({
  adapters,
}: {
  adapters: readonly AdapterFacts[];
}): Violation[] {
  const violations: Violation[] = [];
  for (const adapter of adapters) {
    if (!adapter.sizeClasses.includes("large")) continue;
    if (adapter.id === "postgres") {
      violations.push({
        path: adapter.id,
        message: "the Postgres adapter must never hold the large size class",
      });
    }
    if (
      adapter.maxObjectBytes !== null &&
      adapter.maxObjectBytes < LARGE_CLASS_MIN_OBJECT_BYTES
    ) {
      violations.push({
        path: adapter.id,
        message: `claims the large size class with a ${adapter.maxObjectBytes}-byte per-object cap`,
      });
    }
  }
  return violations;
}

export function formatViolations({
  violations,
}: {
  violations: readonly Violation[];
}): string {
  return violations
    .map(
      (v) =>
        `${v.path}${v.line === undefined ? "" : `:${v.line}`} ${v.message}`,
    )
    .join("\n");
}
