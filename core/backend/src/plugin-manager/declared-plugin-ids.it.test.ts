/**
 * Integration test (real Postgres): plugins installed by a release that did not
 * record their id. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { resolve } from "node:path";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { recordDeclaredPluginIds, recordPluginId } from "./declared-plugin-ids";

setDefaultTimeout(60_000);

describe.skipIf(!isIntegrationEnabled())("plugin ids of older installs (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: resolve(import.meta.dir, "..", "..", "drizzle"),
    });
  });
  afterAll(async () => testDb?.dispose());

  it("come from the package, and never replace one on record", async () => {
    const db = testDb.db as unknown as SafeDatabase<Record<string, unknown>>;
    const row = ({ name, type, pluginId, recorded, installed = true }: {
      name: string; type: string; pluginId?: string; recorded?: string; installed?: boolean;
    }) => ({
      name, type, path: `/x/${name}`, version: "1.0.0", isUninstallable: installed,
      metadata: { name, checkstack: { type, ...(pluginId ? { pluginId } : {}) } },
      metadataPluginId: recorded ?? null,
    });
    await testDb.db.insert(schema.plugins).values([
      row({ name: "@acme/voice-backend", type: "backend", pluginId: "voice" }),
      row({ name: "@acme/voice-common", type: "common", pluginId: "voice" }),
      row({ name: "@acme/moved-backend", type: "plugin", pluginId: "old", recorded: "moved" }),
      row({ name: "@acme/silent-backend", type: "backend" }),
      row({ name: "@checkstack/voice-backend", type: "backend", pluginId: "voice", installed: false }),
    ]);

    await recordDeclaredPluginIds({ db });
    await recordPluginId({ db, packageName: "@acme/silent-backend", pluginId: "silent" });
    await recordPluginId({ db, packageName: "@acme/moved-backend", pluginId: "old" });

    const rows = await testDb.db
      .select({ name: schema.plugins.name, id: schema.plugins.metadataPluginId })
      .from(schema.plugins);
    expect(Object.fromEntries(rows.map(({ name, id }) => [name, id]))).toEqual({
      "@acme/voice-backend": "voice",
      "@acme/voice-common": null,
      "@acme/moved-backend": "moved",
      "@acme/silent-backend": "silent",
      "@checkstack/voice-backend": null,
    });
  });
});
