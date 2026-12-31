import { sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type * as schema from "./schema";

/** `old-name.widget.manage` -> `new-name.widget.manage`, for one id column. */
const renamedColumn = ({
  column,
  from,
  to,
}: {
  column: string;
  from: string;
  to: string;
}) =>
  sql`${to}::text || substr(${sql.identifier(column)}, ${from.length + 1}::int)`;

/**
 * Carry the access of a RENAMED plugin over to its new id.
 *
 * Access rule ids, capability ids and the resource types of team grants start
 * with the plugin id (`old-name.widget.manage`). Without this step a role would
 * lose what it granted on the plugin the moment it runs under its new id: the
 * sync that follows deletes rules no loaded plugin registers.
 *
 * Runs before that sync, at every start; only ids of a previous plugin id are
 * touched, so a repeat finds nothing. An entry the new id already has stays as
 * it is. Returns how many entries were carried over.
 */
export async function carryOverRenamedPluginAccess({
  database,
  renamed,
  logger,
}: {
  database: SafeDatabase<typeof schema>;
  /** The loaded plugins with previous ids, oldest first. */
  renamed: ReadonlyArray<{ pluginId: string; previousPluginIds: readonly string[] }>;
  logger: Pick<Logger, "info">;
}): Promise<number> {
  let carried = 0;
  for (const { pluginId, previousPluginIds } of renamed) {
    // Newest first: where two old ids granted something, the recent one wins.
    for (const previous of previousPluginIds.toReversed()) {
      if (previous === pluginId) continue;
      const from = `${previous}.`;
      const to = `${pluginId}.`;
      const newId = renamedColumn({ column: "id", from, to });
      const newRuleId = renamedColumn({ column: "access_rule_id", from, to });
      const newCapabilityId = renamedColumn({ column: "capability_id", from, to });
      const newObjectType = renamedColumn({ column: "object_type", from, to });

      const moved = await database.transaction(async (tx) => {
        const count = async (query: ReturnType<typeof sql>) => {
          const result = await tx.execute(query);
          return result.rowCount ?? 0;
        };
        // The rule rows first: the grants below reference them.
        await tx.execute(sql`
          INSERT INTO access_rule (id, description)
          SELECT ${newId}, description FROM access_rule
           WHERE starts_with(id, ${from})
          ON CONFLICT DO NOTHING
        `);
        let total = 0;
        total += await count(sql`
          INSERT INTO role_access_rule (role_id, access_rule_id, superseded)
          SELECT role_id, ${newRuleId}, superseded FROM role_access_rule
           WHERE starts_with(access_rule_id, ${from})
          ON CONFLICT DO NOTHING
        `);
        total += await count(sql`
          INSERT INTO disabled_public_default_access_rule (access_rule_id, disabled_at)
          SELECT ${newRuleId}, disabled_at FROM disabled_public_default_access_rule
           WHERE starts_with(access_rule_id, ${from})
          ON CONFLICT DO NOTHING
        `);
        await tx.execute(sql`
          INSERT INTO disabled_default_access_rule (access_rule_id, disabled_at)
          SELECT ${newRuleId}, disabled_at FROM disabled_default_access_rule
           WHERE starts_with(access_rule_id, ${from})
          ON CONFLICT DO NOTHING
        `);
        for (const table of [
          "role_access_rule",
          "disabled_public_default_access_rule",
          "disabled_default_access_rule",
        ]) {
          await tx.execute(sql`
            DELETE FROM ${sql.identifier(table)} WHERE starts_with(access_rule_id, ${from})
          `);
        }
        await tx.execute(sql`DELETE FROM access_rule WHERE starts_with(id, ${from})`);

        total += await count(sql`
          INSERT INTO role_capability (role_id, capability_id, effect)
          SELECT role_id, ${newCapabilityId}, effect FROM role_capability
           WHERE starts_with(capability_id, ${from})
          ON CONFLICT DO NOTHING
        `);
        await tx.execute(sql`
          DELETE FROM role_capability WHERE starts_with(capability_id, ${from})
        `);

        // A team grant is only removed once its copy exists: an object has one
        // owning team, and a second one is kept under the old type.
        total += await count(sql`
          INSERT INTO relation_tuple
            (object_type, object_id, relation, subject_type, subject_id, created_at)
          SELECT ${newObjectType}, object_id, relation, subject_type, subject_id, created_at
            FROM relation_tuple
           WHERE starts_with(object_type, ${from})
          ON CONFLICT DO NOTHING
        `);
        await tx.execute(sql`
          DELETE FROM relation_tuple AS old
           USING relation_tuple AS own
           WHERE starts_with(old.object_type, ${from})
             AND own.object_type = ${to}::text || substr(old.object_type, ${from.length + 1}::int)
             AND own.object_id = old.object_id
             AND own.relation = old.relation
             AND own.subject_type = old.subject_type
             AND own.subject_id = old.subject_id
        `);
        return total;
      });
      if (moved > 0) {
        logger.info(
          `Plugin '${pluginId}' was '${previous}' before: carried over ${moved} role and team grant(s).`,
        );
      }
      carried += moved;
    }
  }
  return carried;
}
