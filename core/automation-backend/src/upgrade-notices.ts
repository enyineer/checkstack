import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import { automationRoutes } from "@checkstack/automation-common";
import type { UpgradeNotice } from "@checkstack/updates-backend-api";
import { and, lt, sql } from "drizzle-orm";
import * as schema from "./schema";

/** What 1.0 changed about automations for an upgraded instance. */
export function automationUpgradeNotices({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): UpgradeNotice[] {
  return [
    {
      id: "queued-waits",
      since: "1.0.0",
      kind: "changed",
      label: '"Wait, then run" now waits and runs one at a time',
      body:
        'Before, such an automation started runs side by side, up to its limit, and dropped the events above it. New events now wait and start in the order they arrived. If an automation should run several times at once, set "If it is already running" to "Run both".',
      link: { label: "Automations", href: resolveRoute(automationRoutes.routes.list) },
      // Only who could have had runs side by side: a limit above 1. An
      // automation made after the upgrade has always waited; the editor hides
      // the limit and stores its default, so it says nothing about the old way.
      applies: async (context) => {
        const [concerned] = await db
          .select({ id: schema.automations.id })
          .from(schema.automations)
          .where(
            and(
              sql`${schema.automations.definition}->>'mode' = 'queued' and coalesce((${schema.automations.definition}->>'max_runs')::int, 10) > 1`,
              context?.upgradedAt
                ? lt(schema.automations.createdAt, context.upgradedAt)
                : undefined,
            ),
          )
          .limit(1);
        return concerned !== undefined;
      },
    },
  ];
}
