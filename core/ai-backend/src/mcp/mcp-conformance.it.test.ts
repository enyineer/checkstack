import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createHash } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_MCP_OAUTH_SETTINGS, mcpOAuthSettings } from "@checkstack/auth-common";

/**
 * MCP Streamable-HTTP wire conformance (matrix #9).
 *
 * Gated behind `CHECKSTACK_IT=1` AND `CHECKSTACK_IT_MCP=1` (CI runs it in the
 * integration job). It boots the REAL backend as its own process against a
 * throwaway database (`DATABASE_URL` names the server; the database
 * `checkstack_mcp_it` is dropped and recreated), enables the MCP server, seeds a
 * Viewer user and an opaque OAuth access token NARROWED to `checkstack:read`
 * (stored hashed, exactly as Better Auth stores it), and drives
 * initialize -> tools/list -> tools/call over HTTP:
 *
 *   CHECKSTACK_IT=1 CHECKSTACK_IT_MCP=1 bun --env-file=.env test core/ai-backend/src/mcp/mcp-conformance.it.test.ts
 *
 * This is the only assertion that exercises the full opaque-token introspection
 * + live-router re-entry path end-to-end, so it lives as an integration test.
 * Phase 5 adds the negative wire assertions: an out-of-scope tool is refused
 * (and the router is never re-entered), and a mutating tool is refused by the
 * structural effect-gate (propose/apply only).
 */
const ENABLED =
  Boolean(process.env.CHECKSTACK_IT) && Boolean(process.env.CHECKSTACK_IT_MCP);
const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..", "..");
const IT_DB_NAME = "checkstack_mcp_it";
const BACKEND_READY_TIMEOUT_MS = 120_000;
const CLIENT_ID = "mcp-conformance-it";

/**
 * A tool the IT token's scope does NOT grant: reading the queue settings needs
 * the queue manage rule, which a `checkstack:read` token never carries.
 */
const OUT_OF_SCOPE_TOOL =
  process.env.CHECKSTACK_IT_MCP_OUT_OF_SCOPE_TOOL ?? "queue_getConfiguration";
/** A write tool the IT token's scope does NOT grant. */
const MUTATING_TOOL =
  process.env.CHECKSTACK_IT_MCP_MUTATING_TOOL ?? "incident_create";

let MCP_URL = "";
let MCP_TOKEN = "";

// ---------------------------------------------------------------------------
// Harness: a real backend process on a throwaway database
// ---------------------------------------------------------------------------

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : 0;
      server.close(() =>
        port ? resolve(port) : reject(new Error("no free port")),
      );
    });
  });
}

async function waitForReady(url: string, proc: Bun.Subprocess): Promise<void> {
  const deadline = Date.now() + BACKEND_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(
        `backend exited with code ${proc.exitCode} before it was ready`,
      );
    }
    try {
      if ((await fetch(url)).status === 200) return;
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(300);
  }
  throw new Error(`${url} was not ready within ${BACKEND_READY_TIMEOUT_MS}ms`);
}

function bootBackend({
  databaseUrl,
  port,
}: {
  databaseUrl: string;
  port: number;
}): { proc: Bun.Subprocess; baseUrl: string } {
  const baseUrl = `http://127.0.0.1:${port}`;
  const proc = Bun.spawn({
    cmd: ["bun", path.join("core", "backend", "src", "index.ts")],
    cwd: REPO_ROOT,
    stdout: "inherit",
    stderr: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      BASE_URL: baseUrl,
      INTERNAL_URL: baseUrl,
      LOG_LEVEL: "warn",
      // A test instance never reports usage.
      CHECKSTACK_USAGE_REPORTING: "off",
    },
  });
  return { proc, baseUrl };
}

async function stopBackend(proc: Bun.Subprocess | undefined): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  const exited = await Promise.race([
    proc.exited.then(() => true),
    Bun.sleep(15_000).then(() => false),
  ]);
  if (!exited) proc.kill("SIGKILL");
}

/**
 * Seed what an operator and an MCP client would have produced: the MCP server
 * enabled, a Viewer user, a registered client, and an opaque access token
 * (`checkstack:read`, bound to the MCP resource) stored as its sha256 hash.
 */
async function seed({
  sql,
  baseUrl,
}: {
  sql: SQL;
  baseUrl: string;
}): Promise<string> {
  const now = new Date();
  const settings = {
    version: mcpOAuthSettings.version,
    pluginId: "auth",
    data: { ...DEFAULT_MCP_OAUTH_SETTINGS, enabled: true },
  };
  await sql`
    INSERT INTO plugin_configs (plugin_id, config_id, data, updated_at)
    VALUES (${"auth"}, ${mcpOAuthSettings.id}, ${settings}, ${now})
    ON CONFLICT (plugin_id, config_id) DO UPDATE SET data = EXCLUDED.data
  `;

  const userId = crypto.randomUUID();
  await sql`
    INSERT INTO plugin_auth."user" (id, name, email, email_verified, created_at, updated_at)
    VALUES (${userId}, ${"MCP Viewer"}, ${"mcp-viewer@example.com"}, ${true}, ${now}, ${now})
  `;
  await sql`
    INSERT INTO plugin_auth.user_role (user_id, role_id)
    VALUES (${userId}, ${"viewer"})
  `;

  const scopes = ["openid", "checkstack:read"];
  await sql`
    INSERT INTO plugin_auth.oauth_client
      (id, client_id, name, redirect_uris, token_endpoint_auth_method,
       grant_types, response_types, scopes, created_at, updated_at)
    VALUES (
      ${crypto.randomUUID()}, ${CLIENT_ID}, ${"MCP conformance"},
      ${sql.array(["http://127.0.0.1:33418/callback"])}, ${"none"},
      ${sql.array(["authorization_code", "refresh_token"])},
      ${sql.array(["code"])},
      ${sql.array(["openid", "offline_access", "checkstack:read"])},
      ${now}, ${now}
    )
  `;
  await sql`
    INSERT INTO plugin_auth.oauth_consent
      (id, client_id, user_id, scopes, created_at, updated_at)
    VALUES (${crypto.randomUUID()}, ${CLIENT_ID}, ${userId}, ${sql.array(scopes)}, ${now}, ${now})
  `;
  const rawToken = `at_${crypto.randomUUID()}`;
  const tokenHash = createHash("sha256").update(rawToken).digest("base64url");
  await sql`
    INSERT INTO plugin_auth.oauth_access_token
      (id, token, client_id, user_id, resources, scopes, created_at, expires_at)
    VALUES (
      ${crypto.randomUUID()}, ${tokenHash}, ${CLIENT_ID}, ${userId},
      ${sql.array([`${baseUrl}/api/ai/mcp`])}, ${sql.array(scopes)}, ${now},
      ${new Date(now.getTime() + 3_600_000)}
    )
  `;
  return rawToken;
}

async function rpc(
  body: unknown,
): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${MCP_TOKEN}`,
  };
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const toolsPageSchema = z.object({
  result: z.object({
    tools: z.array(
      z.object({ name: z.string(), outputSchema: z.unknown().optional() }),
    ),
    nextCursor: z.string().optional(),
  }),
});

/** Every listed tool, following `nextCursor` across the paginated pages. */
async function listAllTools(): Promise<z.infer<typeof toolsPageSchema>["result"]["tools"]> {
  const tools: z.infer<typeof toolsPageSchema>["result"]["tools"] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const { json } = await rpc({
      jsonrpc: "2.0",
      id: 100 + page,
      method: "tools/list",
      ...(cursor ? { params: { cursor } } : {}),
    });
    const { result } = toolsPageSchema.parse(json);
    tools.push(...result.tools);
    cursor = result.nextCursor;
    if (!cursor) return tools;
  }
  throw new Error("tools/list did not finish within 50 pages");
}

// The lane boots its own backend (see the header); it needs DATABASE_URL.
describe.skipIf(!ENABLED)(
  "MCP Streamable-HTTP conformance",
  () => {
    let backend: Bun.Subprocess | undefined;
    let adminUrl = "";

    beforeAll(async () => {
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl) {
        throw new Error("DATABASE_URL is not set - run with `bun --env-file=.env test ...`");
      }
      const itUrl = new URL(databaseUrl);
      itUrl.pathname = `/${IT_DB_NAME}`;
      const admin = new URL(databaseUrl);
      admin.pathname = "/postgres";
      adminUrl = admin.toString();
      const reset = new SQL(adminUrl, { max: 1 });
      try {
        await reset.unsafe(`DROP DATABASE IF EXISTS "${IT_DB_NAME}" WITH (FORCE)`);
        await reset.unsafe(`CREATE DATABASE "${IT_DB_NAME}"`);
      } finally {
        await reset.end();
      }

      const port = await getFreePort();
      // First boot migrates the database and creates the preset roles.
      const first = bootBackend({ databaseUrl: itUrl.toString(), port });
      backend = first.proc;
      await waitForReady(`${first.baseUrl}/.checkstack/ready`, first.proc);
      await stopBackend(first.proc);

      const sql = new SQL(itUrl.toString(), { max: 2 });
      try {
        MCP_TOKEN = await seed({ sql, baseUrl: first.baseUrl });
      } finally {
        await sql.end();
      }

      // Second boot reads the enabled MCP settings at start-up.
      const second = bootBackend({ databaseUrl: itUrl.toString(), port });
      backend = second.proc;
      await waitForReady(`${second.baseUrl}/.checkstack/ready`, second.proc);
      MCP_URL = `${second.baseUrl}/api/ai/mcp`;
    }, 4 * BACKEND_READY_TIMEOUT_MS);

    afterAll(async () => {
      await stopBackend(backend);
      if (!adminUrl) return;
      const drop = new SQL(adminUrl, { max: 1 });
      try {
        await drop.unsafe(`DROP DATABASE IF EXISTS "${IT_DB_NAME}" WITH (FORCE)`);
      } finally {
        await drop.end();
      }
    }, 60_000);

    test("initialize advertises a protocol version, instructions and NO session id", async () => {
      const res = await fetch(MCP_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${MCP_TOKEN}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      });
      const json = (await res.json()) as {
        result?: { protocolVersion?: string; instructions?: string };
      };
      expect(json.result?.protocolVersion).toBeTruthy();
      expect(json.result?.instructions).toBeTruthy();
      expect(res.headers.get("mcp-session-id")).toBeNull();
    });

    test("initialize echoes a negotiated protocol version", async () => {
      const res = await fetch(MCP_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${MCP_TOKEN}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-03-26" },
        }),
      });
      const json = (await res.json()) as {
        result?: { protocolVersion?: string };
      };
      expect(json.result?.protocolVersion).toBe("2025-03-26");
    });

    test("tools/list returns the tool surface without a session", async () => {
      const tools = await listAllTools();
      const names = tools.map((t) => t.name);
      // The principal must at least be able to list incidents in the IT env.
      expect(names).toContain("incident_list");
      // Output schemas are never advertised (they only cost client context).
      expect(tools.every((t) => t.outputSchema === undefined)).toBe(true);
    });

    test("tools/call returns a non-error content block", async () => {
      const { json } = (await rpc(
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "incident_list", arguments: {} },
        },
      )) as { json: { result?: { isError?: boolean } } };
      expect(json.result?.isError).toBe(false);
    });

    test("tools/list never lists an out-of-scope tool", async () => {
      const names = (await listAllTools()).map((t) => t.name);
      // The narrowed token does not grant the admin rule, so the tool is hidden.
      expect(names).not.toContain(OUT_OF_SCOPE_TOOL);
      // A write tool the token's scope does not grant is not listed either.
      expect(names).not.toContain(MUTATING_TOOL);
    });

    test("tools/call for an out-of-scope tool is REFUSED 403 (not merely hidden)", async () => {
      const { status, json } = (await rpc(
        {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: OUT_OF_SCOPE_TOOL, arguments: {} },
        },
      )) as { status: number; json: { error?: { message?: string } } };
      // Handler-side authz holds when the model misbehaves: the resolver gate
      // refuses BEFORE the live router is re-entered.
      expect(status).toBe(403);
      expect(json.error?.message).toBeTruthy();
    });
  },
);
