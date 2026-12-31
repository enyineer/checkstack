/**
 * Break-glass CLI for sign-in lockouts. Runs directly against the database
 * (DATABASE_URL), so it works when nobody can sign in anymore.
 *
 *   bun run auth:break-glass enable-password-login
 *   bun run auth:break-glass list-link-requests
 *   bun run auth:break-glass approve-link <requestId>
 *
 * Every action is written to the identity audit log with actor `cli`. The
 * running instances pick up a re-enabled strategy within a minute (the auth
 * settings reconcile), or immediately after a restart.
 *
 * In the container image: `docker exec <container> bun run auth:break-glass ...`
 * (`pg` and `@checkstack/drizzle-helper` ship as runtime deps of the backend).
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { pluginMetadata } from "@checkstack/auth-common";
import * as schema from "../schema";
import {
  allowAnyLinkTarget,
  decideLinkRequests,
  listLinkRequests,
  recordIdentityAudit,
} from "../account-linking-store";
import { STRATEGY_META_CONFIG_VERSION } from "../meta-config";

export const BREAK_GLASS_ACTOR = "cli";

const CommandSchema = z.discriminatedUnion("command", [
  z.object({ command: z.literal("enable-password-login") }),
  z.object({ command: z.literal("list-link-requests") }),
  z.object({
    command: z.literal("approve-link"),
    requestId: z.string().min(1).max(200),
  }),
]);
export type BreakGlassCommand = z.infer<typeof CommandSchema>;

export const USAGE = `Usage:
  bun run auth:break-glass enable-password-login
  bun run auth:break-glass list-link-requests
  bun run auth:break-glass approve-link <requestId>`;

/** Parse argv (after the script name) into a command, or undefined. */
export function parseBreakGlassArgs({
  args,
}: {
  args: readonly string[];
}): BreakGlassCommand | undefined {
  const [command, requestId] = args;
  const parsed = CommandSchema.safeParse({ command, requestId });
  return parsed.success ? parsed.data : undefined;
}

/**
 * Turn password login back on: writes the credential strategy's meta config
 * exactly as the settings page would (plugin_configs, versioned record).
 */
export async function enablePasswordLogin({
  pool,
  db,
  configTable = "public.plugin_configs",
}: {
  pool: Pool;
  db: SafeDatabase<typeof schema>;
  /** The platform config table (overridden only by the integration test). */
  configTable?: "public.plugin_configs" | "plugin_configs";
}): Promise<void> {
  const record = {
    version: STRATEGY_META_CONFIG_VERSION,
    pluginId: pluginMetadata.pluginId,
    data: { enabled: true },
  };
  await pool.query(
    `INSERT INTO ${configTable} (plugin_id, config_id, data, updated_at)
     VALUES ($1, $2, $3::jsonb, now())
     ON CONFLICT (plugin_id, config_id)
     DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [pluginMetadata.pluginId, "credential.meta", JSON.stringify(record)],
  );
  await recordIdentityAudit({
    runner: db,
    actorId: BREAK_GLASS_ACTOR,
    action: "password-login-re-enabled",
    targetUserId: undefined,
    details: {},
  });
}

export async function runBreakGlass({
  command,
  pool,
  db,
  print,
}: {
  command: BreakGlassCommand;
  pool: Pool;
  db: SafeDatabase<typeof schema>;
  print: (line: string) => void;
}): Promise<boolean> {
  switch (command.command) {
    case "enable-password-login": {
      await enablePasswordLogin({ pool, db });
      print(
        "Password login is enabled. Running instances apply it within a minute (or restart them).",
      );
      return true;
    }
    case "list-link-requests": {
      const requests = await listLinkRequests({
        db,
        status: "pending",
        limit: 500,
      });
      if (requests.length === 0) print("No pending link requests.");
      for (const r of requests) {
        print(
          `${r.id}  ${r.providerId}:${r.accountId}  asserted ${r.assertedEmail}  ->  ${r.targetUserName} <${r.targetUserEmail}>${r.expired ? "  (expired)" : ""}`,
        );
      }
      return true;
    }
    case "approve-link": {
      const [result] = await decideLinkRequests({
        db,
        ids: [command.requestId],
        decision: "approve",
        actorId: BREAK_GLASS_ACTOR,
        // Shell access to the server: the operator may link onto anyone.
        mayApproveForTarget: allowAnyLinkTarget,
        // A separate process: it cannot mark the shared cookie-cache marker.
        // The session rows are deleted, so a cookie-cached copy ends within
        // SESSION_COOKIE_CACHE_MAX_AGE_SECONDS.
        onSessionsRevoked: async () => {},
      });
      print(`${result.id}: ${result.outcome}`);
      return result.outcome === "approved";
    }
  }
}

async function main(): Promise<void> {
  const command = parseBreakGlassArgs({ args: process.argv.slice(2) });
  if (!command) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set.");
    process.exitCode = 2;
    return;
  }
  const authSchema = getPluginSchemaName(pluginMetadata.pluginId);
  const pool = new Pool({
    connectionString,
    // UTC, like the platform's own connections: `timestamp` columns hold UTC.
    options: `-c search_path=${authSchema},public -c TimeZone=UTC`,
  });
  try {
    const db = drizzle(pool, { schema }) as unknown as SafeDatabase<
      typeof schema
    >;
    const ok = await runBreakGlass({
      command,
      pool,
      db,
      print: (line) => console.log(line),
    });
    process.exitCode = ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  await main();
}
