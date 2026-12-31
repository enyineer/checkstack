import { defaults, type ClientBase, type PoolConfig } from "pg";
import { DrizzleQueryError } from "drizzle-orm";
import { NodePgPreparedQuery } from "drizzle-orm/node-postgres";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import { z } from "zod";

const zoneRowSchema = z.object({ zone: z.string() });

type ConnectionLogger = Pick<Logger, "warn" | "error">;

/**
 * What every connection of the platform needs before its first statement.
 *
 * ## The session runs in UTC
 *
 * Columns of type `timestamp` hold UTC: Drizzle writes and reads them that way.
 * Postgres fills `defaultNow()` and `now()` in such a column with the wall clock
 * of the SESSION, which is the zone of the server unless the client says
 * otherwise. On a server in Berlin every such value would be hours in the
 * future, so runs, limits and windows would be judged wrongly. A connection
 * pooler follows a `SET TIME ZONE`, but may refuse startup options.
 *
 * ## A lost connection does not end the process
 *
 * When Postgres closes a connection (restart, failover, an administrator), the
 * client emits `error`, and an `error` nobody listens to ends the process. The
 * pool listens only while the client is idle, so the listener here stays for the
 * life of the client. The query in progress rejects by itself, and the pool
 * drops the client when it is released.
 */
export function databaseClientOptions({
  poolName,
  logger,
}: {
  poolName: string;
  logger: ConnectionLogger;
}): Required<Pick<PoolConfig, "onConnect">> {
  return {
    // The pool awaits it before it hands the client out.
    onConnect: async (client: ClientBase): Promise<void> => {
      client.on("error", (error) => {
        logger.warn(
          `Lost a database connection (${poolName}): ${extractErrorMessage(error)}`,
        );
      });
      await client.query("SET TIME ZONE 'UTC'");
    },
  };
}

/** A `Date` bound to raw SQL is sent in UTC too, whatever zone the process has. */
export function sendDatesInUtc(): void {
  defaults.parseInputDatesAsUTC = true;
}

/**
 * Report a database session that is not in UTC, which only something between the
 * platform and Postgres can cause (a pooler that drops session settings).
 */
export async function checkSessionTimeZone({
  client,
  logger,
}: {
  client: { query: (sql: string) => Promise<{ rows: unknown[] }> };
  logger: ConnectionLogger;
}): Promise<boolean> {
  const { rows } = await client.query("SELECT current_setting('TimeZone') AS zone");
  const { zone } = zoneRowSchema.parse(rows[0]);
  if (zone === "UTC") return true;
  logger.error(
    `The database session uses the time zone ${zone} instead of UTC, so stored times are wrong. Checkstack sets UTC on every connection: check that a connection pooler in between keeps session settings.`,
  );
  return false;
}

let valuesKeptOut = false;

/**
 * Keep the values of a failed statement out of its error.
 *
 * Drizzle puts every bound value into the message of the error it throws, and
 * messages end up in logs, also in those of libraries that log for themselves
 * (sign-in sessions, reset links and message texts are bound values). This runs
 * where every statement of the platform and its plugins passes, so no place that
 * logs has to know about it. The SQL text and the reason stay.
 */
export function keepQueryValuesOutOfErrors(): void {
  if (valuesKeptOut) return;
  valuesKeptOut = true;
  const { execute } = NodePgPreparedQuery.prototype;
  NodePgPreparedQuery.prototype.execute = async function (placeholderValues) {
    try {
      return await execute.call(this, placeholderValues);
    } catch (error) {
      if (error instanceof DrizzleQueryError) removeValues(error);
      throw error;
    }
  };
}

function removeValues(error: DrizzleQueryError): void {
  const { message } = error;
  error.message = `Failed query: ${error.query}`;
  // The stack starts with the message.
  error.stack = error.stack?.replace(message, () => error.message);
  error.params = [];
}
