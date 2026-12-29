/**
 * Postgres conformance of the rewrite a READ triggers (a secret an older release
 * stored in the clear): it lands only while the row
 * still holds what was read, so it never undoes a save another pod made in
 * between. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { resolve } from "node:path";
import { type SafeDatabase } from "@checkstack/backend-api";
import {
  Versioned,
  migrationChain,
  secret,
  type Logger,
} from "@checkstack/common";
import { isEncrypted } from "@checkstack/backend-api/host";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { z } from "zod";
import * as schema from "../schema";
import { ConfigServiceImpl } from "./config-service";

// Real migrations on a busy machine take longer than the default 5 s.
setDefaultTimeout(60_000);

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const logger: Logger = { info() {}, warn() {}, error() {}, debug() {} };
const config = new Versioned({
  version: 1,
  schema: z.object({
    url: z.string(),
    tls: z.object({ ca: secret().optional() }).default({}),
  }),
});

describe.skipIf(!isIntegrationEnabled())("config service (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const pod = (reencryptDelayMs: number) =>
    new ConfigServiceImpl(
      "demo",
      testDb.openPool().db as unknown as SafeDatabase<Record<string, unknown>>,
      logger,
      { reencryptDelayMs },
    );
  const stored = async () => {
    const { rows } = await testDb.pool.query<{
      data: { data: { url: string; tls: { ca?: string } } };
    }>("SELECT data FROM plugin_configs WHERE config_id = 'c'");
    return rows[0].data.data;
  };
  const settle = () => new Promise((done) => setTimeout(done, 250));

  beforeAll(async () => {
    process.env.ENCRYPTION_MASTER_KEY ??= "0123456789abcdef".repeat(4);
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => testDb?.dispose());
  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE plugin_configs");
    await testDb.pool.query(
      "INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ('demo', 'c', $1)",
      [JSON.stringify({ version: 1, pluginId: "demo", data: { url: "old", tls: { ca: "clear" } } })],
    );
  });

  it("encrypts a clear secret in place, with several pods reading at once", async () => {
    await Promise.all(
      [pod(0), pod(0), pod(0)].map((service) => service.get({ id: "c", config })),
    );
    await settle();
    const row = await stored();
    expect(row.url).toBe("old");
    expect(isEncrypted(row.tls.ca ?? "")).toBe(true);
    expect((await pod(0).get({ id: "c", config }))?.tls.ca).toBe("clear");
  });

  it("leaves a row of an older version alone, so a pod of the previous release can read it", async () => {
    const renamed = new Versioned({
      version: 2,
      schema: z.object({ address: z.string(), tls: z.object({ ca: secret().optional() }).default({}) }),
      migrations: migrationChain<{ url: string; tls: { ca?: string } }>({
        examples: [{ url: "old", tls: {} }],
      }).step({
        fromVersion: 1,
        toVersion: 2,
        description: "url is now address",
        migrate: ({ url, tls }) => ({ address: url, tls }),
      }),
    });
    const before = await stored();
    expect(await pod(60_000).get({ id: "c", config: renamed })).toEqual({ address: "old", tls: { ca: "clear" } });
    await settle();
    expect(await stored()).toEqual(before);

    // Once the rollout is over, the clear secret is encrypted in the new shape.
    await pod(0).get({ id: "c", config: renamed });
    await settle();
    const { rows } = await testDb.pool.query<{ data: { version: number; data: { address: string; tls: { ca: string } } } }>(
      "SELECT data FROM plugin_configs WHERE config_id = 'c'",
    );
    expect(rows[0]?.data).toMatchObject({ version: 2, data: { address: "old" } });
    expect(isEncrypted(rows[0]?.data.data.tls.ca ?? "")).toBe(true);
    expect(await pod(0).get({ id: "c", config: renamed })).toEqual({ address: "old", tls: { ca: "clear" } });
  });

  it("does not undo a save that happens between the read and the rewrite", async () => {
    const reader = pod(0);
    const reading = reader.get({ id: "c", config });
    // Hold the row, so the rewrite of the reader waits behind this save.
    const client = await testDb.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT 1 FROM plugin_configs WHERE config_id = 'c' FOR UPDATE");
      await reading;
      await settle();
      await client.query(
        "UPDATE plugin_configs SET data = $1 WHERE config_id = 'c'",
        [JSON.stringify({ version: 1, pluginId: "demo", data: { url: "saved", tls: {} } })],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    await settle();
    expect(await stored()).toEqual({ url: "saved", tls: {} });
  });

  describe("getMany", () => {
    const insert = async ({ id, url, secretValue }: { id: string; url: string; secretValue?: string }) =>
      pod(60_000).set({ id, config, data: { url, tls: { ca: secretValue } } });

    it("reads many rows in ONE statement and answers what get answers", async () => {
      await insert({ id: "a", url: "ua", secretValue: "sa" });
      await insert({ id: "b", url: "ub" });
      const opened = testDb.openPool();
      const service = new ConfigServiceImpl(
        "demo",
        opened.db as unknown as SafeDatabase<Record<string, unknown>>,
        logger,
        { reencryptDelayMs: 60_000 },
      );
      let statements = 0;
      const query = opened.pool.query.bind(opened.pool) as (...args: unknown[]) => unknown;
      (opened.pool as unknown as { query: unknown }).query = (...args: unknown[]) => {
        statements += 1;
        return query(...args);
      };

      const found = await service.getMany({
        entries: ["a", "b", "missing", "c"].map((id) => ({ id, config })),
      });

      expect(statements).toBe(1);
      expect([...found.keys()].sort()).toEqual(["a", "b", "c"]);
      expect(found.get("a")).toEqual(await service.get({ id: "a", config }));
      expect(found.get("a")?.tls.ca).toBe("sa");
      expect(found.get("b")?.url).toBe("ub");
    });

    it("one row that cannot be read fails the call, or is reported and left out", async () => {
      await insert({ id: "a", url: "ua", secretValue: "sa" });
      await testDb.pool.query(
        "INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ('demo', 'broken', $1)",
        [JSON.stringify({ version: 1, pluginId: "demo", data: { url: 5, tls: {} } })],
      );
      const entries = ["broken", "a"].map((id) => ({ id, config }));
      await expect(pod(60_000).getMany({ entries })).rejects.toThrow();
      const unreadable: string[] = [];
      const found = await pod(60_000).getMany({
        entries,
        onUnreadable: ({ id }) => unreadable.push(id),
      });
      expect(unreadable).toEqual(["broken"]);
      expect(found.get("a")?.tls.ca).toBe("sa");
      expect(found.has("broken")).toBe(false);
    });

    it("reads nothing for an empty list", async () => {
      expect((await pod(60_000).getMany({ entries: [] })).size).toBe(0);
    });

    it("never reaches the rows of another plugin", async () => {
      await insert({ id: "a", url: "mine" });
      await testDb.pool.query(
        "INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ('other', 'a', $1)",
        [JSON.stringify({ version: 1, pluginId: "other", data: { url: "theirs", tls: {} } })],
      );
      const found = await pod(60_000).getMany({ entries: [{ id: "a", config }] });
      expect(found.get("a")?.url).toBe("mine");
    });
  });
});
