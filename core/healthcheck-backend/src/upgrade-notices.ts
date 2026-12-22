import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import type { UpgradeNotice } from "@checkstack/updates-backend-api";
import { sql } from "drizzle-orm";
import * as schema from "./schema";

/** What 1.0 changed about health checks on an upgraded instance. */
export function healthcheckUpgradeNotices({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): UpgradeNotice[] {
  return [
    {
      id: "problems-instead-of-flips",
      since: "1.0.0",
      kind: "changed",
      title: "A check that keeps failing and recovering sends fewer messages",
      body:
        "A failing check opens one problem, and the problem closes once the check stayed healthy for its recovery time. A check that goes up and down sends four messages in all instead of one per change. The number of good runs you required was converted into a recovery time.",
      link: {
        label: "Health checks",
        href: resolveRoute(healthcheckRoutes.routes.config),
      },
    },
    {
      id: "rules-keep-old-comparison",
      since: "1.0.0",
      kind: "changed",
      title: "Your health check rules give the same results as before",
      body:
        "New rules treat a missing field as a failure and never turn text into numbers. The rules you already had keep comparing the old way. A rule moves to the new comparison when you change what it compares, or with one click under its More options.",
      link: {
        label: "Health checks",
        href: resolveRoute(healthcheckRoutes.routes.config),
      },
      applies: async () => {
        const [row] = await db
          .select({ id: schema.healthCheckConfigurations.id })
          .from(schema.healthCheckConfigurations)
          .where(
            sql`${schema.healthCheckConfigurations.collectors}::text like '%"legacyComparison": true%'`,
          )
          .limit(1);
        return row !== undefined;
      },
    },
  ];
}
