/**
 * The key rotation command itself, on a database built by the real migrations,
 * against a real Postgres. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import path from "node:path";
import { decrypt, encrypt } from "@checkstack/backend-api/host";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { Pool } from "pg";
import { runCoreMigrations } from "../utils/run-core-migrations";
import { runPluginMigrations } from "../utils/run-plugin-migrations";
import { prepareRuntimeMigrationsFolder } from "../utils/strip-public-schema";

setDefaultTimeout(60_000);

const ADMIN_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const ROOT = path.resolve(import.meta.dir, "../../../..");
const OLD_KEY = "11".repeat(32);
const NEW_KEY = "22".repeat(32);
const LOCAL = `"${getPluginSchemaName("secrets-backend-local")}"`;
const GITOPS = `"${getPluginSchemaName("gitops")}"`;

describe.skipIf(!isIntegrationEnabled())("the key rotation command (Postgres)", () => {
  const name = `it_rekey_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const savedKey = process.env.ENCRYPTION_MASTER_KEY;
  let admin: Pool;
  let pool: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: ADMIN_URL });
    await admin.query(`CREATE DATABASE "${name}"`);
    pool = new Pool({ connectionString: url.toString(), max: 2 });
    await runCoreMigrations({
      pool,
      migrationsFolder: path.join(ROOT, "core/backend/drizzle"),
    });
  });
  afterAll(async () => {
    process.env.ENCRYPTION_MASTER_KEY = savedKey;
    await pool?.end();
    if (admin) {
      await dropTestDatabase({ pool: admin, name });
      await admin.end();
    }
  });

  async function install({ pluginId, dir }: { pluginId: string; dir: string }) {
    const { folder, cleanup } = prepareRuntimeMigrationsFolder({
      migrationsFolder: path.join(ROOT, dir, "drizzle"),
    });
    try {
      await runPluginMigrations({
        pool,
        migrationsFolder: folder,
        migrationsSchema: getPluginSchemaName(pluginId),
      });
    } finally {
      cleanup();
    }
  }

  async function rotate(): Promise<{ code: number; output: string }> {
    const child = Bun.spawn(
      [process.execPath, "run", path.join(ROOT, "core/backend/scripts/reencrypt-secrets.ts")],
      {
        env: {
          ...process.env,
          DATABASE_URL: url.toString(),
          ENCRYPTION_MASTER_KEY: NEW_KEY,
          ENCRYPTION_MASTER_KEY_PREVIOUS: OLD_KEY,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, output: out + err };
  }

  it("does not report success for a database it finds no secret store in", async () => {
    const { code, output } = await rotate();
    expect(code).toBe(1);
    expect(output).not.toContain("You can now drop the old key");
  });

  it("moves every stored secret to the new key", async () => {
    await install({ pluginId: "secrets-backend-local", dir: "plugins/secrets-backend-local" });
    await install({ pluginId: "gitops", dir: "core/gitops-backend" });
    process.env.ENCRYPTION_MASTER_KEY = OLD_KEY;
    const [named, setting, token, field] = ["named", "setting", "token", "field"].map((v) => encrypt(v));
    await pool.query(
      `INSERT INTO ${LOCAL}.secrets (id, name, encrypted_value) VALUES ('s1', 'API_KEY', $1)`,
      [named],
    );
    await pool.query(
      "INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ('p', 'c', $1)",
      [{ version: 1, data: { password: setting, host: "h" } }],
    );
    await pool.query(
      `INSERT INTO ${GITOPS}.providers (id, type, target, path_pattern, auth_token, config)
       VALUES ('g1', 'x', 'o/r', '*', $1, $2), ('g2', 'x', 'o/r', '*', NULL, NULL)`,
      [token, { extra: field }],
    );

    const { code, output } = await rotate();
    expect(output).toContain("You can now drop the old key");
    expect(code).toBe(0);

    process.env.ENCRYPTION_MASTER_KEY = NEW_KEY;
    const secret = await pool.query(`SELECT encrypted_value AS v FROM ${LOCAL}.secrets`);
    const config = await pool.query("SELECT data FROM plugin_configs");
    const provider = await pool.query(
      `SELECT auth_token, config FROM ${GITOPS}.providers WHERE id = 'g1'`,
    );
    expect(decrypt(secret.rows[0].v)).toBe("named");
    expect(decrypt(config.rows[0].data.data.password)).toBe("setting");
    expect(config.rows[0].data.data.host).toBe("h");
    expect(decrypt(provider.rows[0].auth_token)).toBe("token");
    expect(decrypt(provider.rows[0].config.extra)).toBe("field");
  });

  it("names a value no key opens and does not report success", async () => {
    process.env.ENCRYPTION_MASTER_KEY = "99".repeat(32);
    await pool.query(
      `INSERT INTO ${LOCAL}.secrets (id, name, encrypted_value) VALUES ('orphan-row', 'LOST', $1)`,
      [encrypt("lost")],
    );
    const { code, output } = await rotate();
    expect(code).toBe(1);
    expect(output).toContain("orphan-row");
    expect(output).not.toContain("You can now drop the old key");
  });
});
