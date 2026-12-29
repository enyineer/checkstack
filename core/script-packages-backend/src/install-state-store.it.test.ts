/**
 * The stored lockfile belongs to the stored hash, on a real Postgres. Gated
 * behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { resolve } from "node:path";
import type { SafeDatabase } from "@checkstack/backend-api";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { createInstallStateStore } from "./install-state-store";
import { computeLockfileHash } from "./lockfile";
import * as schema from "./schema";
import { createRegistryConfigStore } from "./stores";

setDefaultTimeout(60_000);

describe.skipIf(!isIntegrationEnabled())("install state (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let db: SafeDatabase<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: resolve(import.meta.dir, "..", "drizzle"),
    });
    db = testDb.db as unknown as SafeDatabase<typeof schema>;
  });
  afterAll(async () => testDb?.dispose());

  it("returns the lockfile with its own hash only", async () => {
    const store = createInstallStateStore(db);
    const manifest = [{ name: "a", version: "1.0.0", integrity: "sha512-a" }];
    const bunLock = "the lockfile";
    const lockfileHash = computeLockfileHash(manifest, bunLock);
    await store.setReady({ lockfileHash, manifest, bunLock, totalSizeBytes: 1 });
    expect(await store.load()).toMatchObject({ lockfileHash, bunLock });

    // A server of an earlier version stores an install without the column.
    await db
      .update(schema.scriptPackageInstallState)
      .set({ lockfileHash: computeLockfileHash(manifest) });
    expect((await store.load()).bunLock).toBeNull();
  });

  it("keeps the secret refs of scoped registries out of the public config", async () => {
    const store = createRegistryConfigStore(db);
    const scoped = {
      scope: "@acme",
      registryUrl: "https://npm.acme.test/",
      authSecretRef: "ref",
    };
    await store.set({ scopedRegistries: [scoped] });
    expect((await store.get()).scopedRegistries).toEqual([
      {
        scope: "@acme",
        registryUrl: "https://npm.acme.test/",
        hasAuthToken: true,
      },
    ]);
    expect(await store.scopedRegistries()).toEqual([scoped]);
  });
});
