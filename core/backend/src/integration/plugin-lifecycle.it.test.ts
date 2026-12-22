/**
 * Integration test (real Postgres, the real backend process, a real plugin
 * package): install, secrets, upgrade, failed upgrade, id clash, uninstall and
 * reinstall, each followed by a restart, and two instances sharing one database.
 *
 * It drives the backend over HTTP like the Plugins page does. No registry is
 * reachable: what an installed plugin shares with the platform must come from
 * the platform.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { Client, Pool } from "pg";
import { packFeedsPlugin, type FeedsPluginOptions } from "./plugin-lifecycle.fixture";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..", "..");
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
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
  async items() {
    return this.call<{ version: string; items: Array<Record<string, string>> }>(
      "acme-feeds/listItems",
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
    await first.restart();
    expect((await first.items()).data).toEqual({ version: "1.0.0", items: [{ id: "kept" }] });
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

  it("brings a second instance along, and says how each one fared", async () => {
    await second.start();
    expect((await second.items()).data.version).toBe("1.1.0");

    const result = await first.install({ version: "1.3.0", withNoteColumn: true });
    expect(result.status, result.message).toBe(200);
    expect(result.data.pendingInstances).toBe(0);
    expect(result.data.instances).toEqual([
      expect.objectContaining({ status: "running", version: "1.3.0" }),
      expect.objectContaining({ status: "running", version: "1.3.0" }),
    ]);
    expect((await second.items()).data.version).toBe("1.3.0");
  }, 600_000);

  it("uninstalls everywhere and keeps the data when asked to", async () => {
    const result = await second.uninstall({ deleteData: false });
    expect(result.status, result.message).toBe(200);
    expect((await first.items()).status).toBe(404);
    expect((await second.items()).status).toBe(404);
    expect(await schemas()).toEqual(["plugin_acme-feeds", "plugin_healthcheck"]);
    await second.stop();
    await first.restart();
    expect((await first.items()).status).toBe(404);
  }, 600_000);

  it("finds the data again when it is reinstalled", async () => {
    const result = await first.install({ version: "1.3.0", withNoteColumn: true });
    expect(result.status, result.message).toBe(200);
    expect((await first.items()).data.items).toEqual([{ id: "kept", note: "migrated" }]);
    await first.restart();
    expect((await first.items()).data.items).toHaveLength(1);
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
