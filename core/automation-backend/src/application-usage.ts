import type { SafeDatabase } from "@checkstack/backend-api";
import { asc, eq } from "drizzle-orm";
import { resolveRoute } from "@checkstack/common";
import {
  automationAccess,
  automationRoutes,
  pluginMetadata,
} from "@checkstack/automation-common";
import type { ApplicationUsageContributor } from "@checkstack/auth-backend-api";
import * as schema from "./schema";

/**
 * Tells the applications page which automations run as an application, before
 * one is deleted: without it they can no longer do anything.
 */
export function createAutomationApplicationUsage({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): ApplicationUsageContributor {
  return {
    id: pluginMetadata.pluginId,
    label: "Automation",
    access: { pluginMetadata, rule: automationAccess.read },
    async listUses({ applicationId }) {
      const t = schema.automations;
      const rows = await db
        .select({ id: t.id, name: t.name })
        .from(t)
        .where(eq(t.runAsApplicationId, applicationId))
        .orderBy(asc(t.name));
      return rows.map((row) => ({
        objectId: row.id,
        objectName: row.name,
        href: resolveRoute(automationRoutes.routes.edit, { automationId: row.id }),
      }));
    },
  };
}
