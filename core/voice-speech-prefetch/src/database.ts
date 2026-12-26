import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";

/**
 * The same Postgres the app uses, one small pool per plugin schema. The app
 * scopes every query with `SET LOCAL search_path` per transaction; a one-shot
 * command can simply give each pool its schema as the session default.
 */
export interface PrefetchDatabase {
  /** Pool for the platform's own tables (`plugin_configs`). */
  publicPool: Pool;
  /** A typed database scoped to the schema of `pluginId` (`plugin_<id>`). */
  scoped<S extends Record<string, unknown>>(args: {
    pluginId: string;
    schema: S;
  }): SafeDatabase<S>;
  /** A plain pool scoped to a plugin's schema (for a reader that issues its own SQL). */
  poolFor(args: { pluginId: string }): Pool;
  close(): Promise<void>;
}

const searchPath = ({ pluginId }: { pluginId: string }) =>
  `-c search_path=${getPluginSchemaName(pluginId)},public`;

export function openDatabase({
  connectionString,
}: {
  connectionString: string;
}): PrefetchDatabase {
  const pools: Pool[] = [];
  const open = (options?: string) => {
    const pool = new Pool({
      connectionString,
      max: 2,
      ...(options ? { options } : {}),
    });
    // A pool emits 'error' for an idle client that died; without a listener it would crash the process.
    pool.on("error", () => {});
    pools.push(pool);
    return pool;
  };
  return {
    publicPool: open(),
    scoped({ pluginId, schema }) {
      return drizzle({ client: open(searchPath({ pluginId })), schema });
    },
    poolFor({ pluginId }) {
      return open(searchPath({ pluginId }));
    },
    async close() {
      await Promise.allSettled(pools.map((pool) => pool.end()));
    },
  };
}
