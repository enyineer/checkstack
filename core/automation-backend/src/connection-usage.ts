import type { SafeDatabase } from "@checkstack/backend-api";
import { sql } from "drizzle-orm";
import { resolveRoute } from "@checkstack/common";
import {
  automationAccess,
  automationRoutes,
  pluginMetadata,
} from "@checkstack/automation-common";
import type { ConnectionUsageContributor } from "@checkstack/integration-backend-api";
import * as schema from "./schema";

/**
 * Tells the integrations page which automations use a connection, before one
 * is deleted. A connection id can stand in the config of any trigger or step,
 * so the whole definition is searched for it.
 */
export function createAutomationConnectionUsage({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): ConnectionUsageContributor {
  return {
    id: pluginMetadata.pluginId,
    label: "Automation",
    access: { pluginMetadata, rule: automationAccess.read },
    async listUses({ connectionId }) {
      const t = schema.automations;
      const rows = await db
        .select({ id: t.id, name: t.name })
        .from(t)
        // Quoted, as it stands in the JSON, so a longer id that starts alike is no match.
        .where(sql`position(${JSON.stringify(connectionId)} in ${t.definition}::text) > 0`);
      return rows.map((row) => ({
        objectId: row.id,
        objectName: row.name,
        href: resolveRoute(automationRoutes.routes.edit, { automationId: row.id }),
      }));
    },
  };
}
