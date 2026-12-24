import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import type { ConnectionUsageContributor } from "@checkstack/integration-backend-api";
import { oncallAccess, oncallRoutes, pluginMetadata } from "@checkstack/oncall-common";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

/**
 * Tells the integrations page which schedules are read through a connection and
 * which tools get the on-call alerts through it, before one is deleted.
 */
export function createOncallConnectionUsages({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): ConnectionUsageContributor[] {
  return [
    {
      id: `${pluginMetadata.pluginId}.schedule`,
      label: "On-call schedule",
      access: { pluginMetadata, rule: oncallAccess.schedule.read },
      async listUses({ connectionId }) {
        const t = schema.schedules;
        const rows = await db
          .select({ id: t.id, name: t.name })
          .from(t)
          .where(eq(t.providerConfigRef, connectionId));
        return rows.map((row) => ({
          objectId: row.id,
          objectName: row.name,
          href: resolveRoute(oncallRoutes.routes.scheduleEdit, { scheduleId: row.id }),
        }));
      },
    },
    {
      id: `${pluginMetadata.pluginId}.paging-sync`,
      label: "Sync of on-call alerts",
      // The rule that lists the sync targets.
      access: { pluginMetadata, rule: oncallAccess.policy.manage },
      async listUses({ connectionId }) {
        const t = schema.pagingSyncTargets;
        const rows = await db
          .select({ id: t.id, name: t.name })
          .from(t)
          .where(eq(t.connectionRef, connectionId));
        return rows.map((row) => ({
          objectId: row.id,
          objectName: row.name,
          href: resolveRoute(oncallRoutes.routes.pagingSync),
        }));
      },
    },
  ];
}
