import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { createPostgresStorageAdapter } from "../plugins/storage-postgres-backend/src/index";
import { localStorageAdapter } from "../plugins/storage-local-backend/src/index";
import { s3StorageAdapter } from "../plugins/storage-s3-backend/src/index";
import { PLATFORM_PLUGINS } from "../core/scripts/src/doctor/dependency-direction.logic";
import {
  findAdapterDependencyViolations,
  findLargeClassAdapterViolations,
  findOwnBlobStores,
  findPostgresBlobStorage,
  formatViolations,
  type PackageNode,
  type SourceFile,
} from "./storage-guards.logic";

/**
 * Storage guards: big files never go into Postgres, no feature rolls its own
 * blob store, adapters depend on the contract only, and no adapter that cannot
 * hold large files claims the large class. Each guard is proven twice: it
 * passes on the real repo, and it FAILS on a synthetic breakage.
 */

const ROOT = path.join(import.meta.dir, "..");

async function readSources(): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const pattern of [
    "core/*/src/**/*.{ts,tsx}",
    "plugins/*/src/**/*.{ts,tsx}",
  ]) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (file.includes("node_modules") || file.includes("/generated/"))
        continue;
      files.push({
        path: file,
        content: readFileSync(path.join(ROOT, file), "utf8"),
      });
    }
  }
  return files;
}

async function readPackages(): Promise<PackageNode[]> {
  const packages: PackageNode[] = [];
  for (const pattern of ["core/*/package.json", "plugins/*/package.json"]) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const manifest = JSON.parse(
        readFileSync(path.join(ROOT, file), "utf8"),
      ) as {
        name?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      if (!manifest.name) continue;
      packages.push({
        name: manifest.name,
        directory: path.dirname(file),
        dependencies: [
          ...Object.keys(manifest.dependencies ?? {}),
          ...Object.keys(manifest.devDependencies ?? {}),
          ...Object.keys(manifest.peerDependencies ?? {}),
        ].filter((name) => name.startsWith("@checkstack/")),
      });
    }
  }
  return packages;
}

describe("no blobs in Postgres outside the Postgres storage adapter", () => {
  test("the repository is clean", async () => {
    const violations = findPostgresBlobStorage({ files: await readSources() });
    expect(formatViolations({ violations })).toBe("");
  });

  test("fails on large objects, a bytea column and a base64 text column", () => {
    const files: SourceFile[] = [
      {
        path: "plugins/x-backend/src/store.ts",
        content: "await db.execute(sql`select lo_import('/tmp/f')`);",
      },
      {
        path: "plugins/x-backend/src/store2.ts",
        content: "SELECT * FROM pg_largeobject",
      },
      {
        path: "plugins/y-backend/src/schema.ts",
        content: 'const bytea = customType({ dataType: () => "bytea" });',
      },
      {
        path: "plugins/z-backend/src/schema.ts",
        content:
          'export const t = pgTable("t", { data: text("data") }); // base64 of the model',
      },
    ];
    const violations = findPostgresBlobStorage({ files });
    expect(violations.map((v) => v.path).toSorted()).toEqual([
      "plugins/x-backend/src/store.ts",
      "plugins/x-backend/src/store2.ts",
      "plugins/y-backend/src/schema.ts",
      "plugins/z-backend/src/schema.ts",
    ]);
  });

  test("the Postgres adapter itself and the reviewed installer-artifact schema are exempt", () => {
    const files: SourceFile[] = [
      {
        path: "plugins/storage-postgres-backend/src/schema.ts",
        content: 'dataType: () => "bytea"',
      },
      {
        path: "core/backend/src/schema.ts",
        content: 'tarball: text("tarball"), // base64-encoded bytes',
      },
    ];
    expect(findPostgresBlobStorage({ files })).toEqual([]);
  });
});

describe("no feature defines its own blob store", () => {
  test("the repository is clean", async () => {
    const violations = findOwnBlobStores({ files: await readSources() });
    expect(formatViolations({ violations })).toBe("");
  });

  test("fails on a blob-store extension point, interface and module", () => {
    const files: SourceFile[] = [
      {
        path: "core/foo-backend/src/index.ts",
        content:
          'export const p = createExtensionPoint<BlobStoreExtensionPoint>({ plugin: pluginMetadata, id: "blobStore" });',
      },
      {
        path: "core/foo-backend/src/types.ts",
        content: "export interface ModelBlobStore { put(): void }",
      },
      { path: "core/foo-backend/src/blob-store.ts", content: "export {}" },
    ];
    expect(findOwnBlobStores({ files }).length).toBeGreaterThanOrEqual(3);
  });
});

describe("storage dependency direction", () => {
  test("the repository is clean", async () => {
    const violations = findAdapterDependencyViolations({
      packages: await readPackages(),
    });
    expect(formatViolations({ violations })).toBe("");
  });

  test("storage is a platform plugin in the dependency-direction list", () => {
    expect(PLATFORM_PLUGINS).toContain("storage");
  });

  test("fails when an adapter depends on the backend or on another adapter, not on the contract packages", () => {
    const packages: PackageNode[] = [
      {
        name: "@checkstack/storage-s3-backend",
        directory: "plugins/storage-s3-backend",
        dependencies: [
          "@checkstack/storage-backend-api",
          "@checkstack/storage-backend",
        ],
      },
      {
        name: "@checkstack/storage-local-backend",
        directory: "plugins/storage-local-backend",
        dependencies: [
          "@checkstack/storage-backend-api",
          "@checkstack/storage-common",
          "@checkstack/storage-s3-backend",
        ],
      },
      {
        name: "@checkstack/storage-weird-backend",
        directory: "plugins/storage-weird-backend",
        dependencies: ["@checkstack/backend-api"],
      },
    ];
    const messages = findAdapterDependencyViolations({ packages }).map(
      (v) => v.message,
    );
    expect(
      messages.some(
        (m) =>
          m.includes("storage-backend;") ||
          m.includes("depends on @checkstack/storage-backend;"),
      ),
    ).toBe(true);
    expect(messages.some((m) => m.includes("depends on @checkstack/storage-common"))).toBe(false);
    expect(messages.some((m) => m.includes("storage-s3-backend"))).toBe(true);
    expect(
      messages.some((m) =>
        m.includes("must depend on @checkstack/storage-backend-api"),
      ),
    ).toBe(true);
  });

  test("fails when the platform depends on an adapter", () => {
    const packages: PackageNode[] = [
      {
        name: "@checkstack/storage-s3-backend",
        directory: "plugins/storage-s3-backend",
        dependencies: ["@checkstack/storage-backend-api"],
      },
      {
        name: "@checkstack/storage-backend",
        directory: "core/storage-backend",
        dependencies: ["@checkstack/storage-s3-backend"],
      },
    ];
    const violations = findAdapterDependencyViolations({ packages });
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("stays ignorant of adapters");
  });
});

describe("the large size class", () => {
  const adapters = [
    createPostgresStorageAdapter({ db: {} as never }),
    localStorageAdapter,
    s3StorageAdapter,
  ];

  test("no shipped adapter that cannot hold large files claims it", () => {
    const violations = findLargeClassAdapterViolations({
      adapters: adapters.map((adapter) => ({
        id: adapter.id,
        sizeClasses: adapter.sizeClasses,
        maxObjectBytes: adapter.capabilities.maxObjectBytes,
      })),
    });
    expect(formatViolations({ violations })).toBe("");
  });

  test("the Postgres adapter holds small files only, capped at 25 MB", () => {
    const postgres = adapters[0]!;
    expect(postgres.sizeClasses).toEqual(["small"]);
    expect(postgres.capabilities.maxObjectBytes).toBe(25 * 1024 * 1024);
  });

  test("fails when the Postgres adapter, or a small-capped adapter, claims large", () => {
    expect(
      findLargeClassAdapterViolations({
        adapters: [
          {
            id: "postgres",
            sizeClasses: ["small", "large"],
            maxObjectBytes: 25 * 1024 * 1024,
          },
        ],
      }).length,
    ).toBe(2);
    expect(
      findLargeClassAdapterViolations({
        adapters: [
          {
            id: "tiny",
            sizeClasses: ["large"],
            maxObjectBytes: 5 * 1024 * 1024,
          },
        ],
      }).length,
    ).toBe(1);
    expect(
      findLargeClassAdapterViolations({
        adapters: [
          { id: "bucket", sizeClasses: ["large"], maxObjectBytes: null },
        ],
      }),
    ).toEqual([]);
  });
});
