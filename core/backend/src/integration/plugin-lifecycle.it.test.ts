/**
 * Integration test (real Postgres, the real backend process, a real plugin
 * package): install, secrets, upgrade, failed upgrade, id clash, uninstall and
 * reinstall, each followed by a restart, and two instances sharing one database.
 *
 * It drives the backend over HTTP like the Plugins page does. No registry is
 * reachable: what an installed plugin shares with the platform must come from
 * the platform.
 *
 * The part with two instances runs on Redis, as every setup with more than one
 * instance does: they share the plugin's jobs and events.
 *
 * Gated behind `CHECKSTACK_IT=1`; connections from `CHECKSTACK_IT_PG_URL` and
 * `CHECKSTACK_IT_REDIS_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { RedisClient } from "bun";
import { Client, Pool } from "pg";
import { packFeedsPlugin, type FeedsPluginOptions } from "./plugin-lifecycle.fixture";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..", "..");
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const REDIS_URL = new URL(process.env.CHECKSTACK_IT_REDIS_URL ?? "redis://localhost:6379");
const PACKAGE = "@acme/feeds-backend";
const SECRET = "s3cr3t-feed-token";
/** A start takes well under a minute; a busy CI runner gets the rest. */
const BOOT_TIMEOUT_MS = 280_000;

async function freePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

interface RpcResult<T> {
  status: number;
  data: T;
  message: string;
  code: string | undefined;
}

/** One backend process with its own disk, on the shared database. */
class Instance {
  private process: ReturnType<typeof Bun.spawn> | undefined;
  private base = "";
  private log = "";
  readonly runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-instance-"));

  constructor(private readonly databaseUrl: string) {}

  async start(): Promise<void> {
    const port = await freePort();
    this.base = `http://127.0.0.1:${port}`;
    this.log = "";
    const child = Bun.spawn({
      cmd: ["bun", path.join("core", "backend", "src", "index.ts")],
      cwd: REPO_ROOT,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        DATABASE_URL: this.databaseUrl,
        PORT: String(port),
        BASE_URL: this.base,
        INTERNAL_URL: this.base,
        NODE_ENV: "development",
        CHECKSTACK_DEV_AUTH: "true",
        CHECKSTACK_USAGE_REPORTING: "off",
        CHECKSTACK_INSTANCE_HEARTBEAT_MS: "1000",
        CHECKSTACK_RUNTIME_PLUGINS_DIR: this.runtimeDir,
        BETTER_AUTH_SECRET: "0123456789abcdef".repeat(4),
        ENCRYPTION_MASTER_KEY: "00112233445566778899aabbccddeeff".repeat(2),
        // Nothing may be downloaded.
        BUN_CONFIG_REGISTRY: "http://127.0.0.1:1/",
      },
    });
    this.process = child;
    const collect = async (stream: ReadableStream<Uint8Array>) => {
      const decoder = new TextDecoder();
      for await (const chunk of stream) {
        this.log += decoder
          .decode(chunk)
          .split("\n")
          .filter((line) => !line.includes("/.checkstack/ready"))
          .join("\n");
      }
    };
    void collect(child.stdout);
    void collect(child.stderr);
    const deadline = Date.now() + BOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`The backend exited (${child.exitCode}):\n${this.log.slice(-8000)}`);
      }
      try {
        const response = await fetch(`${this.base}/.checkstack/ready`);
        if (((await response.json()) as { ready: boolean }).ready) return;
      } catch {
        // Not listening yet.
      }
      await Bun.sleep(500);
    }
    throw new Error(`The backend never became ready:\n${this.log.slice(-8000)}`);
  }

  async stop(): Promise<void> {
    this.process?.kill("SIGTERM");
    await Promise.race([this.process?.exited, Bun.sleep(20_000)]);
    this.process?.kill("SIGKILL");
    this.process = undefined;
  }

  /** A container restart: same database, and a disk without the plugins. */
  async restart(): Promise<void> {
    await this.stop();
    fs.rmSync(this.runtimeDir, { recursive: true, force: true });
    await this.start();
  }

  async call<T>(procedure: string, input?: unknown): Promise<RpcResult<T>> {
    const response = await fetch(`${this.base}/api/${procedure}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input === undefined ? {} : { json: input }),
    });
    const text = await response.text();
    let json: { message?: string; data?: { code?: string } } = {};
    try {
      json = (JSON.parse(text) as { json?: typeof json }).json ?? JSON.parse(text);
    } catch {
      json = { message: text };
    }
    return {
      status: response.status,
      data: json as T,
      message: json.message ?? "",
      code: json.data?.code,
    };
  }

  async upload(options: FeedsPluginOptions): Promise<{ type: "tarball"; artifactId: string }> {
    const body = new FormData();
    body.set(
      "file",
      new File([(await packFeedsPlugin(options)).slice()], "plugin.tgz", { type: "application/gzip" }),
    );
    const response = await fetch(`${this.base}/api/pluginmanager/upload-tarball`, {
      method: "POST",
      body,
    });
    const json = (await response.json()) as { artifactId: string; error?: string };
    expect(response.status, json.error).toBe(200);
    return { type: "tarball", artifactId: json.artifactId };
  }

  async install(options: FeedsPluginOptions) {
    return this.call<{
      change: string;
      version: string;
      previousVersion?: string;
      pendingInstances: number;
      instances: Array<{ status: string; version: string }>;
    }>("pluginmanager/install", {
      source: await this.upload(options),
      confirm: options.packageName ?? PACKAGE,
    });
  }

  async uninstall({ deleteData }: { deleteData: boolean }) {
    return this.call<{ schemasKept: string[] }>("pluginmanager/uninstall", {
      pluginName: PACKAGE,
      deleteSchema: deleteData,
      deleteConfigs: deleteData,
      cascade: false,
      confirm: PACKAGE,
    });
  }

  /** The plugin's own API: which version answers, and what it reads. */
  async items(pluginId = "acme-feeds") {
    return this.call<{ version: string; items: Array<Record<string, string>> }>(
      `${pluginId}/listItems`,
      {},
    );
  }

  async installed() {
    const { data } = await this.call<{
      plugins: Array<{
        name: string;
        version: string;
        instances: Array<{
          status: string;
          version: string;
          runningVersion: string | null;
          code: string | null;
          error: string | null;
          warnings: string[];
        }>;
      }>;
    }>("pluginmanager/list");
    return data.plugins.find((plugin) => plugin.name === PACKAGE);
  }
}

describe.skipIf(!isIntegrationEnabled())("plugin lifecycle (real backend)", () => {
  const databaseName = `plugin_lifecycle_${process.pid}`;
  const databaseUrl = (() => {
    const url = new URL(PG_URL);
    url.pathname = `/${databaseName}`;
    return url.toString();
  })();
  let admin: Pool;
  let sql: Client;
  let first: Instance;
  let second: Instance;

  const schemas = async () =>
    (
      await sql.query<{ schema_name: string }>(
        "SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('plugin_acme-feeds', 'plugin_healthcheck') ORDER BY 1",
      )
    ).rows.map((row) => row.schema_name);

  beforeAll(async () => {
    admin = new Pool({ connectionString: PG_URL, max: 1 });
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    sql = new Client({ connectionString: databaseUrl });
    await sql.connect();
    first = new Instance(databaseUrl);
    second = new Instance(databaseUrl);
    await first.start();
  }, 300_000);

  afterAll(async () => {
    await first?.stop();
    await second?.stop();
    await sql?.end();
    if (admin) await dropTestDatabase({ pool: admin, name: databaseName });
    await admin?.end();
    for (const instance of [first, second]) {
      if (instance) fs.rmSync(instance.runtimeDir, { recursive: true, force: true });
    }
  }, 120_000);

  it("previews and installs, without a registry", async () => {
    const preview = await first.call<{ change: string; compatibilityIssues: unknown[] }>(
      "pluginmanager/previewInstall",
      { source: await first.upload({ version: "1.0.0" }) },
    );
    expect(preview.status, preview.message).toBe(200);
    expect(preview.data).toMatchObject({ change: "install", compatibilityIssues: [] });

    const result = await first.install({ version: "1.0.0" });
    expect(result.status, result.message).toBe(200);
    expect(result.data).toMatchObject({
      change: "install",
      version: "1.0.0",
      pendingInstances: 0,
      instances: [{ status: "running", version: "1.0.0" }],
    });
    await first.call("acme-feeds/addItem", { id: "kept" });
    expect((await first.items()).data).toEqual({ version: "1.0.0", items: [{ id: "kept" }] });
  }, 120_000);

  const secretCheck = async (instance: Instance) => {
    const strategies = await instance.call<
      Array<{ id: string; configSchema: { properties: Record<string, unknown> } }>
    >("healthcheck/getStrategies");
    const strategy = strategies.data.find((entry) => entry.id === "acme-feeds.feed");
    expect(strategy?.configSchema.properties.token).toMatchObject({ "x-secret": true });

    const created = await instance.call<{ id: string }>("healthcheck/createConfiguration", {
      name: `Feed ${Date.now()}`,
      strategyId: "acme-feeds.feed",
      config: { url: "https://feeds.invalid", token: SECRET, timeout: 5000 },
      intervalSeconds: 3600,
    });
    expect(created.status, created.message).toBe(200);
    expect(JSON.stringify(created.data)).not.toContain(SECRET);
    const { rows } = await sql.query<{ config: unknown }>(
      `SELECT config FROM "plugin_healthcheck"."health_check_configurations" WHERE id = $1`,
      [created.data.id],
    );
    expect(JSON.stringify(rows)).not.toContain(SECRET);
    expect(JSON.stringify(rows)).toContain("https://feeds.invalid");
    return created.data.id;
  };

  it("keeps a secret field of the plugin encrypted, and never returns it", async () => {
    await secretCheck(first);
  }, 120_000);

  it("runs the same after a restart on an empty disk", async () => {
    const warned = async () => (await first.installed())?.instances.flatMap((i) => i.warnings);
    // It awaits a point no plugin offers: that neither hangs nor goes unsaid.
    expect(await warned()).toEqual([expect.stringContaining("'acme-absent.things'")]);
    await first.restart();
    expect((await first.items()).data).toEqual({ version: "1.0.0", items: [{ id: "kept" }] });
    expect(await warned()).toEqual([expect.stringContaining("'acme-absent.things'")]);
    await secretCheck(first);
  }, 300_000);

  it("encrypts secrets an earlier release stored in plain text", async () => {
    // What a release before 1.0 left behind for an installed plugin.
    const id = await secretCheck(first);
    await sql.query(
      `UPDATE "plugin_healthcheck"."health_check_configurations" SET config = $2 WHERE id = $1`,
      [id, JSON.stringify({ url: "https://feeds.invalid", token: SECRET, timeout: 5000 })],
    );
    await first.restart();
    const { rows } = await sql.query<{ config: { token: string } }>(
      `SELECT config FROM "plugin_healthcheck"."health_check_configurations" WHERE id = $1`,
      [id],
    );
    expect(rows[0]?.config.token).toBeDefined();
    expect(rows[0]?.config.token).not.toBe(SECRET);
  }, 300_000);

  it("upgrades in place, with a migration, and keeps the data", async () => {
    const source = await first.upload({ version: "1.1.0", withNoteColumn: true });
    const preview = await first.call("pluginmanager/previewInstall", { source });
    expect(preview.data).toMatchObject({ change: "upgrade", installedVersion: "1.0.0" });

    const result = await first.install({ version: "1.1.0", withNoteColumn: true });
    expect(result.status, result.message).toBe(200);
    expect(result.data).toMatchObject({ change: "upgrade", previousVersion: "1.0.0" });
    expect((await first.items()).data).toEqual({
      version: "1.1.0",
      items: [{ id: "kept", note: "migrated" }],
    });
    await first.restart();
    expect((await first.items()).data.version).toBe("1.1.0");
  }, 300_000);

  for (const breaks of ["import", "init", "contract", "migration"] as const) {
    it(`goes back to the running version when the new one fails (${breaks})`, async () => {
      const result = await first.install({ version: "1.2.0", withNoteColumn: true, breaks });
      if (breaks === "migration") {
        // 1.1.0 already ran 0001, so its broken twin has nothing left to run.
        expect(result.status, result.message).toBe(200);
        expect((await first.install({ version: "1.1.0", withNoteColumn: true })).data).toMatchObject({
          change: "downgrade",
        });
      } else {
        expect(result.status).toBe(400);
        expect(result.message).toContain(PACKAGE);
        expect(result.code).toMatch(/^CSP\d{3}$/);
      }
      expect((await first.items()).data).toMatchObject({
        version: "1.1.0",
        items: [{ id: "kept" }],
      });
      expect(await first.installed()).toMatchObject({ version: "1.1.0" });
    }, 120_000);
  }

  it("starts without the failed version after a restart", async () => {
    await first.restart();
    expect((await first.items()).data.version).toBe("1.1.0");
  }, 300_000);

  it("refuses the id of a built-in plugin and of an installed one", async () => {
    for (const [packageName, pluginId, owner] of [
      ["@acme/healthcheck", "healthcheck", "a built-in plugin"],
      ["@other/feeds", "acme-feeds", PACKAGE],
    ] as const) {
      const result = await first.install({ version: "1.0.0", packageName, pluginId });
      expect(result.status).toBe(400);
      expect(result.code).toBe("CSP106");
      expect(result.message).toContain(owner);
    }
    expect((await first.call("healthcheck/getStrategies")).status).toBe(200);
  }, 120_000);

  describe("a version that renames the plugin", () => {
    const renamed: FeedsPluginOptions = {
      version: "2.0.0",
      pluginId: "acme-news",
      previousPluginIds: ["acme-feeds"],
      withNoteColumn: true,
    };
    const settingsOf = async () =>
      (
        await sql.query<{ plugin_id: string }>(
          "SELECT plugin_id FROM plugin_configs WHERE config_id = 'renamed-setting'",
        )
      ).rows.map((row) => row.plugin_id);
    const tablesOf = async (schema: string) =>
      (
        await sql.query("SELECT 1 FROM information_schema.tables WHERE table_schema = $1", [schema])
      ).rowCount;

    it("gives everything back when it does not start", async () => {
      await sql.query(
        `INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ('acme-feeds', 'renamed-setting', '{}')`,
      );
      const before = (await first.items()).data;
      const result = await first.install({ ...renamed, breaks: "init" });
      expect(result.status).toBe(400);
      expect(result.message).toContain(PACKAGE);
      expect((await first.items()).data).toEqual(before);
      expect(await settingsOf()).toEqual(["acme-feeds"]);
      expect(await tablesOf("plugin_acme-news")).toBe(0);
    }, 120_000);

    it("continues with the data of the old id, before its migrations run", async () => {
      const before = (await first.items()).data.items;
      expect(before).not.toEqual([]);
      const result = await first.install(renamed);
      expect(result.status, result.message).toBe(200);
      // 0000 creates "items": it would have run on an empty schema, and the
      // rows would have stayed behind.
      expect((await first.items("acme-news")).data).toEqual({ version: "2.0.0", items: before });
      expect((await first.items()).status).toBe(404);
      expect(await settingsOf()).toEqual(["acme-news"]);
      expect(await tablesOf("plugin_acme-feeds")).toBe(0);
    }, 120_000);

    it("runs under the new id after a restart, and can be renamed back", async () => {
      await first.restart();
      expect((await first.items("acme-news")).data.version).toBe("2.0.0");
      const result = await first.install({
        version: "2.1.0",
        previousPluginIds: ["acme-news"],
        withNoteColumn: true,
      });
      expect(result.status, result.message).toBe(200);
      expect((await first.items()).data.items).not.toEqual([]);
      expect(await settingsOf()).toEqual(["acme-feeds"]);
    }, 300_000);
  });

  it("asks which data to use when the old and the new id both hold some", async () => {
    const news = { pluginId: "acme-news", withNoteColumn: true };
    // The plugin lives under the new id for a while without naming the old one.
    expect((await first.uninstall({ deleteData: false })).status).toBe(200);
    expect((await first.install({ ...news, version: "3.0.0" })).status).toBe(200);
    await first.call("acme-news/addItem", { id: "newer" });
    const result = await first.install({
      ...news,
      version: "3.1.0",
      previousPluginIds: ["acme-feeds"],
    });
    expect(result.status, result.message).toBe(200);
    const ids = async () =>
      (await first.items("acme-news")).data.items.map((item) => item.id).toSorted();
    expect(await ids()).toEqual(["newer"]);

    const conflicts = async () => {
      const list = await first.call<{ conflicts: unknown[] }>("pluginmanager/listDataConflicts");
      expect(list.status, list.message).toBe(200);
      return list.data.conflicts;
    };
    expect(await conflicts()).toEqual([
      expect.objectContaining({ pluginId: "acme-news", previousPluginId: "acme-feeds" }),
    ]);
    const clash = await first.install({ version: "1.0.0", packageName: "@other/feeds" });
    expect(clash.code).toBe("CSP106");
    const chosen = await first.call("pluginmanager/resolveDataConflict", {
      pluginId: "acme-news",
      previousPluginId: "acme-feeds",
      choice: "previous",
    });
    expect(chosen.data).toEqual({ resolved: true });
    expect(await ids()).toContain("kept");
    expect(await conflicts()).toEqual([]);

    const back = await first.install({
      version: "3.2.0",
      previousPluginIds: ["acme-news"],
      withNoteColumn: true,
    });
    expect(back.status, back.message).toBe(200);
  }, 300_000);

  describe("two instances on Redis", () => {
    const redis = new RedisClient(REDIS_URL.toString());
    const keyPrefix = `it-lifecycle-${process.pid}:`;
    const keysOf = async (part: string) =>
      ((await redis.send("KEYS", [`${keyPrefix}*${part}*`])) as string[]).sort();
    /** The recurring jobs of the plugin that Redis holds, by queue. */
    const schedules = async () =>
      (await keysOf("acme-feeds-")).filter((key) => key.endsWith(":repeat"));
    const heard = async () =>
      (
        await sql.query<{ id: string; version: string }>(
          `SELECT id, version FROM "plugin_acme-feeds"."heard" WHERE id LIKE 'r-%' ORDER BY id`,
        )
      ).rows;
    const until = async (check: () => Promise<boolean>) => {
      const deadline = Date.now() + 60_000;
      while (!(await check()) && Date.now() < deadline) await Bun.sleep(250);
    };

    afterAll(async () => {
      const keys = await keysOf("");
      if (keys.length > 0) await redis.send("DEL", keys);
      redis.close();
    });

    it("brings a second instance along, and says how each one fared", async () => {
      const queue = await first.call("queue/updateConfiguration", {
        pluginId: "bullmq",
        config: {
          host: REDIS_URL.hostname,
          port: Number(REDIS_URL.port || 6379),
          db: 0,
          keyPrefix,
          concurrency: 10,
        },
      });
      expect(queue.status, queue.message).toBe(200);
      await second.start();
      expect((await second.items()).data.version).toBe("3.2.0");

      const result = await first.install({ version: "3.3.0", withNoteColumn: true });
      expect(result.status, result.message).toBe(200);
      expect(result.data.pendingInstances).toBe(0);
      expect(result.data.instances).toEqual([
        expect.objectContaining({ status: "running", version: "3.3.0" }),
        expect.objectContaining({ status: "running", version: "3.3.0" }),
      ]);
      expect((await second.items()).data.version).toBe("3.3.0");
    }, 600_000);

    it("hears every event exactly once, also those of a running upgrade", async () => {
      expect((await schedules()).length).toBe(1);
      const sent: string[] = [];
      let upgrading = true;
      const traffic = (async () => {
        for (let n = 0; upgrading; n++) {
          for (const [name, instance] of [["a", first], ["b", second]] as const) {
            const id = `r-${name}-${String(n).padStart(4, "0")}`;
            if ((await instance.call("acme-feeds/addItem", { id })).status === 200) sent.push(id);
          }
          await Bun.sleep(50);
        }
      })();
      const result = await second.install({
        version: "3.4.0",
        withNoteColumn: true,
        startsInMs: 3000,
      });
      upgrading = false;
      await traffic;
      expect(result.status, result.message).toBe(200);
      for (const [name, instance] of [["a", first], ["b", second]] as const) {
        const id = `r-${name}-after`;
        expect((await instance.call("acme-feeds/addItem", { id })).status).toBe(200);
        sent.push(id);
      }

      await until(async () => (await heard()).length >= sent.length);
      const rows = await heard();
      expect(rows.map((row) => row.id)).toEqual([...sent].sort());
      expect(rows.filter((row) => row.id.endsWith("after")).map((row) => row.version)).toEqual([
        "3.4.0",
        "3.4.0",
      ]);
      expect(new Set(rows.map((row) => row.version)).size).toBeGreaterThan(1);
      // The new version still has its one schedule, and only one.
      expect((await schedules()).length).toBe(1);
    }, 300_000);

    it("goes back on both when the new version fails, and keeps its schedule", async () => {
      const result = await first.install({ version: "3.5.0", withNoteColumn: true, breaks: "init" });
      expect(result.status).toBe(400);
      for (const instance of [first, second]) {
        expect((await instance.items()).data.version).toBe("3.4.0");
      }
      expect((await schedules()).length).toBe(1);
    }, 120_000);

    it("uninstalls everywhere and keeps the data when asked to", async () => {
      const result = await second.uninstall({ deleteData: false });
      expect(result.status, result.message).toBe(200);
      expect((await first.items()).status).toBe(404);
      expect((await second.items()).status).toBe(404);
      expect(await schemas()).toEqual(["plugin_acme-feeds", "plugin_healthcheck"]);
      // No run is queued for a plugin nobody has.
      expect(await schedules()).toEqual([]);
      await second.stop();
      await first.restart();
      expect((await first.items()).status).toBe(404);
    }, 600_000);
  });

  it("finds the data again when it is reinstalled", async () => {
    const result = await first.install({ version: "3.4.0", withNoteColumn: true });
    expect(result.status, result.message).toBe(200);
    const { items } = (await first.items()).data;
    expect(items).toContainEqual({ id: "kept", note: "migrated" });
    await first.restart();
    expect((await first.items()).data.items).toHaveLength(items.length);
  }, 600_000);

  it("deletes only its own data", async () => {
    const result = await first.uninstall({ deleteData: true });
    expect(result.status, result.message).toBe(200);
    expect(await schemas()).toEqual(["plugin_healthcheck"]);
    await first.restart();
    expect((await first.install({ version: "1.0.0" })).status).toBe(200);
    expect((await first.items()).data.items).toEqual([]);
  }, 600_000);

  it("starts without an installed plugin that is broken, and says why", async () => {
    // The package in the store is damaged: the platform cannot fix that, and it
    // must not keep the platform from starting.
    await sql.query(
      "UPDATE plugin_artifacts SET tarball = 'AAAA' WHERE plugin_name = $1",
      [PACKAGE],
    );
    await first.restart();
    expect((await first.call("healthcheck/getStrategies")).status).toBe(200);
    expect((await first.installed())?.instances).toEqual([
      expect.objectContaining({ status: "failed", code: "CSP706" }),
    ]);
  }, 600_000);

  it("leaves a built-in plugin's schema alone when an old clash is uninstalled", async () => {
    // An install from before ids were checked: a package with a built-in id.
    await sql.query(
      `INSERT INTO plugins (name, path, is_uninstallable, type, version, metadata, metadata_plugin_id)
       VALUES ('@acme/healthcheck', '/nowhere', true, 'backend', '1.0.0', '{}', 'healthcheck')`,
    );
    const args = { pluginName: "@acme/healthcheck" };
    expect((await first.call("pluginmanager/previewUninstall", args)).data).toMatchObject({
      schemasToDrop: [],
      schemasKept: [{ schema: "plugin_healthcheck" }],
    });
    const result = await first.call("pluginmanager/uninstall", {
      ...args,
      deleteSchema: true,
      deleteConfigs: true,
      cascade: false,
      confirm: "@acme/healthcheck",
    });
    expect(result.status, result.message).toBe(200);
    expect(await schemas()).toContain("plugin_healthcheck");
    expect((await first.call("healthcheck/getConfigurations")).status).toBe(200);
  }, 120_000);
});
