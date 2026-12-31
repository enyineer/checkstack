/**
 * The storage platform end to end on REAL components (the IT lane):
 *
 * - the real Postgres object index, move store, clean-up state and pod reports
 *   (the SQL that unit tests only see through in-memory fakes);
 * - the real Postgres adapter (its own schema), the real local-folder adapter
 *   and the real S3 adapter against MinIO.
 *
 * `bun run it:up` first, then
 * `CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1 CHECKSTACK_IT_PG_URL=postgres://ituser:it-postgres-pass@127.0.0.1:25432/checkstack_it bun test scripts/storage-platform.it.test.ts`
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AdvisoryLockService } from "../core/backend-api/src";
import {
  bytesToStream,
  sha256Hex,
  StorageNotConfiguredError,
} from "../core/storage-backend-api/src";
import {
  isIntegrationEnabled,
  itServices,
  useTestScriptSandbox,
  withTestDb,
  type TestDb,
} from "../core/test-utils-backend/src";
import { isProtocolItEnabled } from "../core/test-utils-backend/src/it/gating";
import { createAdapterConfigStore } from "../core/storage-backend/src/adapter-config";
import { createAdapterRegistry } from "../core/storage-backend/src/adapter-registry";
import {
  createGcStateStore,
  runGc,
  type GcDeps,
} from "../core/storage-backend/src/gc";
import {
  MOVE_STALE_MS,
  resumeStaleMoves,
  runMove,
  startMove,
  type MoveDeps,
} from "../core/storage-backend/src/move";
import { createMoveStore } from "../core/storage-backend/src/move-store";
import { createNamespaceRegistry } from "../core/storage-backend/src/namespace-registry";
import { createObjectIndex } from "../core/storage-backend/src/object-index";
import * as storageSchema from "../core/storage-backend/src/schema";
import { createConnectionPool } from "../core/storage-backend/src/connection-pool";
import {
  bindStorageService,
  createAdapterConnector,
  createStorageService,
} from "../core/storage-backend/src/storage-service";
import { createMemoryConfig, memorySecrets } from "../core/storage-backend/src/test-support/memory";
import {
  createPodReportStore,
  evaluateVisibility,
  reportVisibility,
} from "../core/storage-backend/src/visibility";
import { createPostgresStorageAdapter } from "../plugins/storage-postgres-backend/src/index";
import { POSTGRES_ADAPTER_ID } from "../plugins/storage-postgres-backend/src/plugin-metadata";
import * as postgresSchema from "../plugins/storage-postgres-backend/src/schema";
import { localStorageAdapter } from "../plugins/storage-local-backend/src/index";
import { LOCAL_ADAPTER_ID } from "../plugins/storage-local-backend/src/plugin-metadata";
import { s3StorageAdapter } from "../plugins/storage-s3-backend/src/index";
import { S3_ADAPTER_ID } from "../plugins/storage-s3-backend/src/plugin-metadata";
import { defaultEsmScriptRunner } from "../core/backend-api/src/sandbox";
import {
  SCRIPT_PACKAGES_NAMESPACE,
  createArchiveStorage,
} from "../core/script-packages-backend/src/blob-storage";
import { performInstall } from "../core/script-packages-backend/src/install-service";
import { createReconcileFsDeps } from "../core/script-packages-backend/src/reconcile-fs";
import { reconcileToHash } from "../core/script-packages-backend/src/reconciler";
import { createCentralResolver } from "../core/script-packages-backend/src/resolver";
import { storePaths } from "../core/script-packages-backend/src/data-dir";
import * as scriptPackagesSchema from "../core/script-packages-backend/src/schema";
import { createBlobIndexStore } from "../core/script-packages-backend/src/stores";

useTestScriptSandbox();

const ROOT = path.resolve(import.meta.dir, "..");
const enabled = isIntegrationEnabled() && isProtocolItEnabled();

describe.skipIf(!enabled)(
  "storage platform on real Postgres, a local folder and MinIO",
  () => {
    let platformDb: TestDb<typeof storageSchema>;
    let adapterDb: TestDb<typeof postgresSchema>;
    let folder: string;
    let h: ReturnType<typeof build>;
    // What the "storage-documents" feature still references (the clean-up test sets it).
    const referencedDocuments: string[] = [];

    function build() {
      const registry = createAdapterRegistry();
      registry.register({
        adapter: createPostgresStorageAdapter({ db: adapterDb.db }),
        owner: { pluginId: "storage-postgres" },
      });
      registry.register({
        adapter: localStorageAdapter,
        owner: { pluginId: "storage-local" },
      });
      registry.register({
        adapter: s3StorageAdapter,
        owner: { pluginId: "storage-s3" },
      });
      const namespaces = createNamespaceRegistry();
      const configs = createAdapterConfigStore({
        config: createMemoryConfig(),
        registry,
      });
      const index = createObjectIndex({ db: platformDb.db });
      const moves = createMoveStore({ db: platformDb.db });
      const gcState = createGcStateStore({ db: platformDb.db });
      const reports = createPodReportStore({ db: platformDb.db });
      const connect = createAdapterConnector({
        registry,
        configs,
        secrets: memorySecrets({}),
        pool: createConnectionPool(),
      });
      const core = createStorageService({
        namespaces,
        configs,
        index,
        connect,
        warn: () => undefined,
      });
      // The platform's own namespaces belong to "storage"; a feature's service is bound to the feature.
      const service = bindStorageService({
        core,
        namespaces,
        owner: { pluginId: "storage" },
      });
      const forPlugin = ({ pluginId }: { pluginId: string }) =>
        bindStorageService({ core, namespaces, owner: { pluginId } });
      const moveDeps: MoveDeps = {
        namespaces,
        configs,
        index,
        moves,
        connect,
        enqueue: async () => undefined,
        logger: { debug() {}, warn() {}, error() {} },
      };
      const gcDeps: GcDeps = {
        namespaces,
        index,
        storage: core,
        state: gcState,
        advisoryLock: {
          tryAcquire: async () => ({ release: async () => undefined }),
        } as unknown as AdvisoryLockService,
        logger: { debug() {}, warn() {}, error() {} },
      };
      return {
        registry,
        namespaces,
        configs,
        index,
        moves,
        gcState,
        reports,
        connect,
        service,
        forPlugin,
        moveDeps,
        gcDeps,
      };
    }

    beforeAll(async () => {
      platformDb = await withTestDb({
        schema: storageSchema,
        migrationsFolder: path.join(ROOT, "core/storage-backend/drizzle"),
      });
      adapterDb = await withTestDb({
        schema: postgresSchema,
        migrationsFolder: path.join(
          ROOT,
          "plugins/storage-postgres-backend/drizzle",
        ),
      });
      folder = await mkdtemp(path.join(tmpdir(), "checkstack-storage-it-"));
      h = build();
      h.service.registerNamespace({
        id: "storage-documents", label: "Test title",
        sizeClass: "small",
        description: "small things",
        listReferenced: async () => referencedDocuments,
      });
      h.service.registerNamespace({
        id: "storage-models", label: "Test title",
        sizeClass: "large",
        description: "big things",
        listReferenced: async () => [],
      });
    });

    afterAll(async () => {
      await platformDb.dispose();
      await adapterDb.dispose();
      await rm(folder, { recursive: true, force: true });
    });

    const sample = (size: number, seed: number) => {
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + seed) % 251;
      return { bytes, sha256: sha256Hex({ bytes }), size };
    };

    it("stores small files in Postgres out of the box and refuses large files until an adapter is chosen", async () => {
      const small = sample(10_000, 1);
      const stored = await h.service.put({
        namespace: "storage-documents",
        sha256: small.sha256,
        size: small.size,
        body: small.bytes,
      });
      expect(stored.adapterId).toBe(POSTGRES_ADAPTER_ID);
      const row = await adapterDb.pool.query(
        `SELECT size, length(data) AS len FROM storage_postgres_object WHERE sha256 = $1`,
        [small.sha256],
      );
      expect(row.rows[0]).toMatchObject({ size: "10000", len: 10_000 });

      const big = sample(1000, 2);
      await expect(
        h.service.put({
          namespace: "storage-models",
          sha256: big.sha256,
          size: big.size,
          body: big.bytes,
        }),
      ).rejects.toBeInstanceOf(StorageNotConfiguredError);
    });

    it("refuses to choose Postgres for large files and keeps it unusable", async () => {
      await h.configs.select({
        sizeClass: "large",
        adapterId: POSTGRES_ADAPTER_ID,
      });
      expect(
        (await h.configs.classSelection({ sizeClass: "large" })).state,
      ).toBe("unconfigured");
      await h.configs.select({ sizeClass: "large", adapterId: null });
    });

    it("stores a large file in a local folder, then moves it to S3 (MinIO) with a verified copy", async () => {
      await h.configs.save({
        adapterId: LOCAL_ADAPTER_ID,
        input: { directory: folder },
      });
      await h.configs.select({
        sizeClass: "large",
        adapterId: LOCAL_ADAPTER_ID,
      });
      const model = sample(8 * 1024 * 1024 + 11, 3);
      await h.service.put({
        namespace: "storage-models",
        sha256: model.sha256,
        size: model.size,
        body: bytesToStream({ bytes: model.bytes }),
      });
      expect(
        (
          await h.service.head({
            namespace: "storage-models",
            sha256: model.sha256,
          })
        )?.adapterId,
      ).toBe(LOCAL_ADAPTER_ID);
      const onDisk = path.join(
        folder,
        "storage-models",
        model.sha256.slice(0, 2),
        model.sha256.slice(2, 4),
        model.sha256,
      );
      expect((await stat(onDisk)).size).toBe(model.size);

      await h.configs.save({
        adapterId: S3_ADAPTER_ID,
        input: {
          endpoint: itServices.minio.url,
          region: itServices.minio.region,
          bucket: itServices.minio.bucket,
          prefix: `platform-it-${crypto.randomUUID().slice(0, 8)}`,
          forcePathStyle: true,
          accessKeyId: itServices.minio.accessKeyId,
          secretAccessKey: itServices.minio.secretAccessKey,
        },
      });
      await h.configs.select({ sizeClass: "large", adapterId: S3_ADAPTER_ID });

      const started = await startMove({ deps: h.moveDeps, sizeClass: "large" });
      expect(started).toMatchObject({ started: true });
      expect(started.state.total).toBe(1);
      // A second start while one is running is refused by the SQL claim.
      expect(
        (await startMove({ deps: h.moveDeps, sizeClass: "large" })).started,
      ).toBe(false);

      await runMove({ deps: h.moveDeps, sizeClass: "large" });
      const done = await h.moves.get({ sizeClass: "large" });
      expect(done).toMatchObject({ status: "completed", moved: 1 });
      expect(done.bytesMoved).toBe(model.size);

      expect(
        (
          await h.service.head({
            namespace: "storage-models",
            sha256: model.sha256,
          })
        )?.adapterId,
      ).toBe(S3_ADAPTER_ID);
      await expect(stat(onDisk)).rejects.toThrow();
      const read = await h.service.get({
        namespace: "storage-models",
        sha256: model.sha256,
      });
      const hash = createHash("sha256");
      const reader = read!.stream.getReader();
      for (;;) {
        const { done: finished, value } = await reader.read();
        if (finished) break;
        hash.update(value);
      }
      expect(hash.digest("hex")).toBe(model.sha256);
      expect(read!.adapterId).toBe(S3_ADAPTER_ID);
    }, 120_000);

    it("never calls a live move stale, whatever the server time zone (timestamps compare in UTC)", async () => {
      // A move claimed a moment ago is alive. A raw Date bound into SQL would be
      // read in the session's zone and make it look an hour old on a CET server.
      await h.moves.claim({
        sizeClass: "large",
        target: S3_ADAPTER_ID,
        total: 1,
        staleMs: MOVE_STALE_MS,
      });
      expect(await h.moves.findStale({ staleMs: MOVE_STALE_MS })).toEqual([]);
      expect(
        await h.moves.resume({ sizeClass: "large", staleMs: MOVE_STALE_MS }),
      ).toBe(false);
      await h.moves.complete({ sizeClass: "large" });
      // A pod report written now survives the prune that removes reports of pods long gone.
      await h.reports.upsert({
        report: {
          podId: "tz-pod",
          adapterId: LOCAL_ADAPTER_ID,
          lastSeenAt: new Date(),
          seesPodIds: [],
        },
      });
      await h.reports.prune({ olderThanMs: 10 * 60 * 1000 });
      expect(
        (await h.reports.recent({ freshMs: 60_000 })).some(
          (r) => r.podId === "tz-pod",
        ),
      ).toBe(true);
      await h.reports.remove({ podId: "tz-pod" });
    });

    it("lets exactly one of two concurrent claims win, and one pod resume a crashed move", async () => {
      const claims = await Promise.all([
        h.moves.claim({
          sizeClass: "small",
          target: POSTGRES_ADAPTER_ID,
          total: 5,
          staleMs: MOVE_STALE_MS,
        }),
        h.moves.claim({
          sizeClass: "small",
          target: POSTGRES_ADAPTER_ID,
          total: 5,
          staleMs: MOVE_STALE_MS,
        }),
      ]);
      expect(claims.filter(Boolean)).toHaveLength(1);

      await platformDb.pool.query(
        `UPDATE storage_move SET updated_at = now() - interval '10 minutes' WHERE size_class = 'small'`,
      );
      expect(await h.moves.findStale({ staleMs: MOVE_STALE_MS })).toHaveLength(
        1,
      );
      const resumed = await Promise.all([
        h.moves.resume({ sizeClass: "small", staleMs: MOVE_STALE_MS }),
        h.moves.resume({ sizeClass: "small", staleMs: MOVE_STALE_MS }),
      ]);
      expect(resumed.filter(Boolean)).toHaveLength(1);
      expect(await resumeStaleMoves({ deps: h.moveDeps })).toBe(0);
      await h.moves.complete({ sizeClass: "small" });
    });

    it("cleans up unreferenced objects past the grace period and keeps the rest", async () => {
      const keep = sample(100, 7);
      const drop = sample(200, 8);
      const fresh = sample(300, 9);
      for (const object of [keep, drop, fresh]) {
        await h.service.put({
          namespace: "storage-documents",
          sha256: object.sha256,
          size: object.size,
          body: object.bytes,
        });
      }
      // The two old ones were stored two days ago; `fresh` just now.
      await platformDb.pool.query(
        `UPDATE storage_object SET created_at = now() - interval '2 days' WHERE sha256 = ANY($1)`,
        [[keep.sha256, drop.sha256]],
      );
      referencedDocuments.splice(0, referencedDocuments.length, keep.sha256);
      const [summary] = await runGc({
        deps: h.gcDeps,
        namespace: "storage-documents",
      });
      // Two unreferenced objects are younger than the grace period: `fresh` and the first test's file.
      expect(summary).toMatchObject({
        ran: true,
        deleted: 1,
        keptWithinGrace: 2,
      });
      expect(
        await h.service.has({
          namespace: "storage-documents",
          sha256: keep.sha256,
        }),
      ).toBe(true);
      expect(
        await h.service.has({
          namespace: "storage-documents",
          sha256: drop.sha256,
        }),
      ).toBe(false);
      expect(
        await h.service.has({
          namespace: "storage-documents",
          sha256: fresh.sha256,
        }),
      ).toBe(true);
      expect(
        (await h.gcState.get({ namespace: "storage-documents" })).lastDeleted,
      ).toBe(1);
    });

    it("lists a namespace newest first with a stable cursor", async () => {
      const page1 = await h.service.list({
        namespace: "storage-documents",
        limit: 1,
      });
      expect(page1.items).toHaveLength(1);
      expect(page1.nextCursor).toBeDefined();
      const page2 = await h.service.list({
        namespace: "storage-documents",
        limit: 5,
        cursor: page1.nextCursor!,
      });
      expect(
        page2.items.every((item) => item.sha256 !== page1.items[0]?.sha256),
      ).toBe(true);
    });

    it("reports whether every instance sees the shared folder, and warns when one does not", async () => {
      await h.configs.select({
        sizeClass: "large",
        adapterId: LOCAL_ADAPTER_ID,
      });
      const a = {
        podId: "pod-a",
        registry: h.registry,
        configs: h.configs,
        connect: h.connect,
        reports: h.reports,
      };
      await reportVisibility(a);
      await reportVisibility({ ...a, podId: "pod-b" });
      // Pod A reports again after pod B's marker exists, so it sees B too.
      await reportVisibility(a);
      const recent = await h.reports.recent({ freshMs: 60_000 });
      const healthy = evaluateVisibility({
        adapterId: LOCAL_ADAPTER_ID,
        sizeClasses: ["large"],
        reports: recent,
        thisPodId: "pod-a",
        now: Date.now(),
      });
      expect(healthy.allVisible).toBe(true);
      expect(healthy.pods.map((pod) => pod.podId)).toEqual(["pod-a", "pod-b"]);

      // Pod C mounts a private folder: it sees only itself, the others cannot see it.
      const privateFolder = await mkdtemp(
        path.join(tmpdir(), "checkstack-private-"),
      );
      await h.reports.upsert({
        report: {
          podId: "pod-c",
          adapterId: LOCAL_ADAPTER_ID,
          lastSeenAt: new Date(),
          seesPodIds: ["pod-c"],
        },
      });
      const split = evaluateVisibility({
        adapterId: LOCAL_ADAPTER_ID,
        sizeClasses: ["large"],
        reports: await h.reports.recent({ freshMs: 60_000 }),
        thisPodId: "pod-a",
        now: Date.now(),
      });
      expect(split.allVisible).toBe(false);
      expect(split.warning).toContain("missing on the others");
      await rm(privateFolder, { recursive: true, force: true });
    });

    // A REAL npm install (needs the network, like the script-packages e2e test):
    // resolve leftpad, publish its archive through the storage platform onto S3
    // (MinIO), reconcile a fresh host from storage and run a script that imports it.
    it.skipIf(process.env.CHECKSTACK_E2E_NETWORK !== "1")(
      "installs a real npm package through the platform, reconciles a fresh host from S3 and runs it",
      async () => {
        const packagesDb = await withTestDb({
          schema: scriptPackagesSchema,
          migrationsFolder: path.join(
            ROOT,
            "core/script-packages-backend/drizzle",
          ),
        });
        const work = await mkdtemp(
          path.join(tmpdir(), "checkstack-sp-platform-"),
        );
        try {
          h.forPlugin({ pluginId: "script-packages" }).registerNamespace({
            id: SCRIPT_PACKAGES_NAMESPACE, label: "Test title",
            sizeClass: "small",
            description: "Package archives",
          });
          await h.configs.select({
            sizeClass: "small",
            adapterId: S3_ADAPTER_ID,
          });
          const index = createBlobIndexStore(packagesDb.db);
          const archives = createArchiveStorage({
            storage: h.service,
            blobIndex: index,
          });

          const installed = await performInstall({
            packages: [{ name: "leftpad", version: "0.0.1", enabled: true }],
            ignoreScripts: true,
            resolver: createCentralResolver({
              scratchDir: path.join(work, "scratch"),
              cacheDir: path.join(work, "cache"),
              registry: {
                registryUrl: "https://registry.npmjs.org/",
                scopedRegistries: [],
              },
            }),
            blobStore: archives.publisher,
            blobIndex: index,
          });
          const entry = installed.manifest[0]!;
          // The archive lives in the platform, on S3, under the SHA-256 the manifest carries.
          const stored = await h.service.head({
            namespace: SCRIPT_PACKAGES_NAMESPACE,
            sha256: entry.blobSha256!,
          });
          expect(stored?.adapterId).toBe(S3_ADAPTER_ID);

          // A second install finds the archive and publishes nothing.
          const again = await performInstall({
            packages: [{ name: "leftpad", version: "0.0.1", enabled: true }],
            ignoreScripts: true,
            resolver: createCentralResolver({
              scratchDir: path.join(work, "scratch2"),
              cacheDir: path.join(work, "cache2"),
              registry: {
                registryUrl: "https://registry.npmjs.org/",
                scopedRegistries: [],
              },
            }),
            blobStore: archives.publisher,
            blobIndex: index,
          });
          expect(again.publishedIntegrities).toEqual([]);
          expect(again.manifest[0]?.blobSha256).toBe(entry.blobSha256);

          const storeRoot = path.join(work, "host");
          const deps = createReconcileFsDeps({
            storeRoot,
            fetchBlob: (input) => archives.fetchBlob(input),
          });
          await reconcileToHash({
            lockfileHash: installed.lockfileHash,
            manifest: installed.manifest,
            bunLock: installed.bunLock,
            deps,
          });
          const run = await defaultEsmScriptRunner.run({
            script: `import leftpad from "leftpad";\nexport default leftpad("7", 3);`,
            context: {},
            timeoutMs: 20_000,
            resolutionRoot: storePaths(storeRoot).current,
          });
          expect(run.error).toBeUndefined();
          expect(run.result).toBe("007");
        } finally {
          await packagesDb.dispose();
          await rm(work, { recursive: true, force: true });
        }
      },
      120_000,
    );
  },
);
